-- ============================================================================
-- NEXCLIN — PROTEÇÃO ANTI-REPLAY E CONSUMO ATÔMICO DE STATE GOOGLE OAUTH 2.0
-- Migration: 20261210000000_google_oauth_single_use_states.sql
--
-- Objetivos:
-- 1. Persistir cada state_nonce emitido em start_oauth vinculado a
--    organization_id, user_id e expiração (TTL curto de 15 minutos).
-- 2. Garantir uso único (single-use) via RPC atômica SECURITY DEFINER com
--    bloqueio de linha (FOR UPDATE) antes da troca do authorization code.
-- 3. Isolar completamente a tabela via RLS e revogação total para anon e
--    authenticated (acesso exclusivo via service_role nas Edge Functions).
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.google_calendar_oauth_states (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state_nonce TEXT NOT NULL UNIQUE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  profile_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  expected_email VARCHAR(255),
  return_origin TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'consumed', 'failed', 'expired')),
  error_code VARCHAR(80),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_gcal_oauth_states_org_status
  ON public.google_calendar_oauth_states (organization_id, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_gcal_oauth_states_expires
  ON public.google_calendar_oauth_states (expires_at);

DROP TRIGGER IF EXISTS trg_gcal_oauth_states_updated_at ON public.google_calendar_oauth_states;
CREATE TRIGGER trg_gcal_oauth_states_updated_at
  BEFORE UPDATE ON public.google_calendar_oauth_states
  FOR EACH ROW
  EXECUTE FUNCTION public.medsync_set_updated_at();

ALTER TABLE public.google_calendar_oauth_states ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.google_calendar_oauth_states FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.google_calendar_oauth_states TO service_role;

CREATE OR REPLACE FUNCTION public.medsync_consume_google_oauth_state(
  p_state_nonce TEXT,
  p_organization_id UUID,
  p_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.google_calendar_oauth_states%ROWTYPE;
BEGIN
  IF p_state_nonce IS NULL OR length(trim(p_state_nonce)) < 8 THEN
    RETURN jsonb_build_object(
      'valid', false,
      'error_code', 'STATE_INVALID_NONCE',
      'message', 'Identificador de segurança OAuth inválido.'
    );
  END IF;

  IF p_organization_id IS NULL OR p_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'valid', false,
      'error_code', 'STATE_INVALID_CONTEXT',
      'message', 'Contexto de usuário ou organização OAuth ausente.'
    );
  END IF;

  SELECT *
  INTO v_row
  FROM public.google_calendar_oauth_states
  WHERE state_nonce = trim(p_state_nonce)
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'valid', false,
      'error_code', 'STATE_NOT_FOUND',
      'message', 'Sessão de autorização OAuth não encontrada ou já descartada.'
    );
  END IF;

  IF v_row.organization_id IS DISTINCT FROM p_organization_id THEN
    RETURN jsonb_build_object(
      'valid', false,
      'error_code', 'STATE_ORG_MISMATCH',
      'message', 'Contexto organizacional do OAuth não corresponde à solicitação original.'
    );
  END IF;

  IF v_row.user_id IS DISTINCT FROM p_user_id THEN
    RETURN jsonb_build_object(
      'valid', false,
      'error_code', 'STATE_USER_MISMATCH',
      'message', 'Usuário da sessão OAuth não corresponde ao iniciador da solicitação.'
    );
  END IF;

  IF v_row.status <> 'pending' THEN
    RETURN jsonb_build_object(
      'valid', false,
      'error_code', 'STATE_REUSED',
      'message', 'Esta solicitação de autorização Google já foi utilizada ou encerrada. Inicie uma nova conexão.'
    );
  END IF;

  IF v_row.expires_at <= now() THEN
    UPDATE public.google_calendar_oauth_states
    SET status = 'expired',
        error_code = 'STATE_EXPIRED'
    WHERE id = v_row.id
      AND status = 'pending';

    RETURN jsonb_build_object(
      'valid', false,
      'error_code', 'STATE_EXPIRED',
      'message', 'Sessão de autorização OAuth expirada. Inicie a conexão novamente no NexClin.'
    );
  END IF;

  UPDATE public.google_calendar_oauth_states
  SET status = 'consumed',
      consumed_at = now(),
      error_code = NULL
  WHERE id = v_row.id
    AND status = 'pending';

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'valid', false,
      'error_code', 'STATE_REUSED',
      'message', 'Esta solicitação de autorização Google já foi utilizada ou encerrada. Inicie uma nova conexão.'
    );
  END IF;

  RETURN jsonb_build_object(
    'valid', true,
    'state_id', v_row.id,
    'organization_id', v_row.organization_id,
    'user_id', v_row.user_id,
    'profile_id', v_row.profile_id,
    'expected_email', v_row.expected_email,
    'return_origin', v_row.return_origin
  );
END;
$$;

REVOKE ALL ON FUNCTION public.medsync_consume_google_oauth_state(TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.medsync_consume_google_oauth_state(TEXT, UUID, UUID) TO service_role;

COMMIT;
