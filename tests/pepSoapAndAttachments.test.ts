import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildEvolutionAttachmentStoragePath,
  detectClinicalMimeTypeFromBytes,
  formatAttachmentFileSize,
  groupAttachmentsByField,
  isMethodFieldCompatible,
  MAX_EVOLUTION_ATTACHMENT_BYTES,
  resolveEvolutionSummaryText,
  sanitizeEvolutionAttachmentFileName,
  validateEvolutionAttachmentFile,
  validateEvolutionDraftBeforeSave,
} from '../src/services/pepAttachmentUtils.ts';
import type { MedicalRecordFieldAttachment } from '../src/types';

const PDF_MAGIC = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const JPEG_MAGIC = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP_MAGIC = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);

test('Magic-byte inspection detects PDF, JPEG, PNG, and WEBP and rejects executables/HTML/SVG', () => {
  assert.equal(detectClinicalMimeTypeFromBytes(PDF_MAGIC), 'application/pdf');
  assert.equal(detectClinicalMimeTypeFromBytes(JPEG_MAGIC), 'image/jpeg');
  assert.equal(detectClinicalMimeTypeFromBytes(PNG_MAGIC), 'image/png');
  assert.equal(detectClinicalMimeTypeFromBytes(WEBP_MAGIC), 'image/webp');

  // ELF / PE / HTML spoofs
  assert.equal(detectClinicalMimeTypeFromBytes(new Uint8Array([0x4d, 0x5a, 0x90, 0x00])), null);
  assert.equal(
    detectClinicalMimeTypeFromBytes(new TextEncoder().encode('<svg onload="alert(1)">')),
    null
  );
  assert.equal(detectClinicalMimeTypeFromBytes(new Uint8Array([0x00, 0x01])), null);
});

test('Attachment validation blocks spoofed extensions, mismatched MIME types, empty files, and >15MB payloads', () => {
  const validPdf = validateEvolutionAttachmentFile({
    fileName: 'laudo_cardiologico.pdf',
    sizeBytes: 245_000,
    headerBytes: PDF_MAGIC,
    declaredMimeType: 'application/pdf',
  });
  assert.deepEqual(validPdf, { valid: true, mimeType: 'application/pdf' });

  const validJpgAlias = validateEvolutionAttachmentFile({
    fileName: 'foto_lesao.jpg',
    sizeBytes: 1_200_000,
    headerBytes: JPEG_MAGIC,
    declaredMimeType: 'image/jpg',
  });
  assert.deepEqual(validJpgAlias, { valid: true, mimeType: 'image/jpeg' });

  const spoofedExt = validateEvolutionAttachmentFile({
    fileName: 'exame.pdf',
    sizeBytes: 1024,
    headerBytes: PNG_MAGIC,
    declaredMimeType: 'application/pdf',
  });
  assert.equal(spoofedExt.valid, false);

  const mismatchedMime = validateEvolutionAttachmentFile({
    fileName: 'exame.png',
    sizeBytes: 1024,
    headerBytes: PNG_MAGIC,
    declaredMimeType: 'image/jpeg',
  });
  assert.equal(mismatchedMime.valid, false);

  const emptyFile = validateEvolutionAttachmentFile({
    fileName: 'vazio.pdf',
    sizeBytes: 0,
    headerBytes: PDF_MAGIC,
  });
  assert.equal(emptyFile.valid, false);

  const oversizedFile = validateEvolutionAttachmentFile({
    fileName: 'tomografia_enorme.pdf',
    sizeBytes: MAX_EVOLUTION_ATTACHMENT_BYTES + 1,
    headerBytes: PDF_MAGIC,
    declaredMimeType: 'application/pdf',
  });
  assert.equal(oversizedFile.valid, false);

  const executableAsPdf = validateEvolutionAttachmentFile({
    fileName: 'payload.pdf',
    sizeBytes: 2048,
    headerBytes: new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]),
    declaredMimeType: 'application/pdf',
  });
  assert.equal(executableAsPdf.valid, false);
});

test('SOAP vs Evolução Livre validation preserves method independence without artificial cross-field requirements', () => {
  // Free text does NOT require chiefComplaint or therapeuticPlan
  const validFreeText = validateEvolutionDraftBeforeSave({
    consultationType: 'free_text',
    chiefComplaint: '',
    therapeuticPlan: '',
    evolutionNotes: 'Paciente comparece em retorno apresentando boa resposta à terapia.',
  });
  assert.deepEqual(validFreeText, { valid: true });

  const emptyFreeText = validateEvolutionDraftBeforeSave({
    consultationType: 'free_text',
    chiefComplaint: 'Dor torácica',
    therapeuticPlan: 'ECG',
    evolutionNotes: '   ',
  });
  assert.equal(emptyFreeText.valid, false);

  // SOAP requires chiefComplaint and therapeuticPlan even if evolutionNotes is filled
  const validSoap = validateEvolutionDraftBeforeSave({
    consultationType: 'soap',
    chiefComplaint: 'Cefaleia frontal há 3 dias',
    therapeuticPlan: 'Analgesia e hidratação; retorno em 7 dias.',
    evolutionNotes: '',
  });
  assert.deepEqual(validSoap, { valid: true });

  const incompleteSoap = validateEvolutionDraftBeforeSave({
    consultationType: 'soap',
    chiefComplaint: 'Cefaleia',
    therapeuticPlan: '',
    evolutionNotes: 'Texto solto',
  });
  assert.equal(incompleteSoap.valid, false);
});

test('Method/field compatibility and multi-tenant storage path sanitation follow strict prefixes', () => {
  assert.equal(isMethodFieldCompatible('soap', 'subjective'), true);
  assert.equal(isMethodFieldCompatible('soap', 'objective'), true);
  assert.equal(isMethodFieldCompatible('soap', 'assessment'), true);
  assert.equal(isMethodFieldCompatible('soap', 'plan'), true);
  assert.equal(isMethodFieldCompatible('soap', 'free_evolution'), false);

  assert.equal(isMethodFieldCompatible('free_text', 'free_evolution'), true);
  assert.equal(isMethodFieldCompatible('free_text', 'subjective'), false);
  assert.equal(isMethodFieldCompatible('free_text', 'plan'), false);

  const safeName = sanitizeEvolutionAttachmentFileName('Receita & Exame (Atenção) #01.pdf');
  assert.match(safeName, /^[a-zA-Z0-9._-]+$/);

  const storagePath = buildEvolutionAttachmentStoragePath({
    organizationId: '11111111-1111-4111-8111-111111111111',
    patientId: '22222222-2222-4222-8222-222222222222',
    medicalRecordId: '33333333-3333-4333-8333-333333333333',
    fieldKey: 'objective',
    fileName: 'Exame Físico Foto 1.png',
    uniqueToken: 'tok123',
  });

  assert.equal(
    storagePath,
    '11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/evolutions/33333333-3333-4333-8333-333333333333/objective/tok123_Exame_Fisico_Foto_1.png'
  );
});

test('Attachment grouping separates direct field attachments from post-signature addendum attachments', () => {
  const base: Omit<MedicalRecordFieldAttachment, 'id' | 'fieldKey' | 'addendumId'> = {
    organizationId: 'org-1',
    branchId: 'branch-1',
    patientId: 'pat-1',
    medicalRecordId: 'rec-1',
    evolutionMethod: 'soap',
    storageBucket: 'medical-documents',
    storagePath: 'org-1/pat-1/evolutions/rec-1/subjective/doc.pdf',
    fileName: 'doc.pdf',
    mimeType: 'application/pdf',
    fileSizeBytes: 5000,
    uploadedByName: 'Dr. Newton Mureb',
    createdAt: '2026-12-10T10:00:00Z',
  };

  const attachments: MedicalRecordFieldAttachment[] = [
    { ...base, id: 'att-1', fieldKey: 'subjective' },
    { ...base, id: 'att-2', fieldKey: 'objective', mimeType: 'image/png', fileName: 'img.png' },
    { ...base, id: 'att-3', fieldKey: 'plan', addendumId: 'add-9' },
    { ...base, id: 'att-4', fieldKey: 'free_evolution', evolutionMethod: 'free_text' },
  ];

  const grouped = groupAttachmentsByField(attachments);
  assert.equal(grouped.byField.subjective.length, 1);
  assert.equal(grouped.byField.objective.length, 1);
  assert.equal(grouped.byField.assessment.length, 0);
  assert.equal(grouped.byField.plan.length, 0); // belongs to addendum, not direct draft slot
  assert.equal(grouped.byField.free_evolution.length, 1);
  assert.equal(grouped.byAddendum.get('add-9')?.length, 1);
});

test('Summary resolver and file-size formatting handle both SOAP and Evolução Livre gracefully', () => {
  assert.equal(
    resolveEvolutionSummaryText({
      consultationType: 'free_text',
      chiefComplaint: '',
      therapeuticPlan: '',
      evolutionNotes: 'Evolução narrativa completa da consulta.',
    }),
    'Evolução narrativa completa da consulta.'
  );

  assert.equal(
    resolveEvolutionSummaryText({
      consultationType: 'soap',
      chiefComplaint: 'Queixa S',
      therapeuticPlan: 'Conduta P',
      evolutionNotes: 'Notas extras',
    }),
    'Queixa S'
  );

  assert.equal(formatAttachmentFileSize(512), '1 KB');
  assert.equal(formatAttachmentFileSize(2048), '2 KB');
  assert.equal(formatAttachmentFileSize(2 * 1024 * 1024 + 512 * 1024), '2.5 MB');
});

test('PEP incremental migration enforces non-destructive schema, CFM 1.821/2007 immutability, RLS, and license guards', () => {
  const migrationPath = path.resolve(
    process.cwd(),
    'supabase/migrations/20261213000000_pep_free_evolution_and_field_attachments.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');

  // Preserves existing Dr. Newton Mureb records with nullable columns + NOT VALID checks
  assert.match(sql, /ALTER COLUMN chief_complaint DROP NOT NULL/i);
  assert.match(sql, /ALTER COLUMN therapeutic_plan DROP NOT NULL/i);
  assert.match(sql, /chk_medical_records_consultation_type[\s\S]*NOT VALID/i);
  assert.match(sql, /chk_medical_records_signed_content_by_method[\s\S]*NOT VALID/i);

  // Dedicated attachments table with 15MB cap & strict field compatibility
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.medical_record_field_attachments/i);
  assert.match(sql, /file_size_bytes > 0 AND file_size_bytes <= 15728640/i);
  assert.match(sql, /'subjective', 'objective', 'assessment', 'plan', 'free_evolution'/i);

  // CFM immutability trigger + storage immutability check
  assert.match(sql, /trg_mr_field_attachments_security/i);
  assert.match(sql, /CFM_IMMUTABLE/i);
  assert.match(sql, /medsync_assert_patient_is_active/i);
  assert.match(sql, /medsync_storage_object_is_immutable/i);

  // Multi-tenant RLS + License write guards + private bucket
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/i);
  assert.match(sql, /AS RESTRICTIVE FOR INSERT/i);
  assert.match(sql, /medsync_org_has_active_write_access/i);
  assert.match(sql, /'medical-documents'/i);
  assert.doesNotMatch(sql, /\bDROP TABLE\b|\bTRUNCATE\b/i);
});
