import React from 'react';
import {
  Rocket,
  Building2,
  Stethoscope,
  Users,
  CalendarDays,
  FileText,
  ClipboardList,
  LayoutDashboard,
  Globe,
  ShieldCheck,
  LifeBuoy,
} from 'lucide-react';
import { HelpCategory } from '../types';

export const HelpCenterIcon: React.FC<{
  name: HelpCategory['iconName'];
  className?: string;
}> = ({ name, className = 'w-4 h-4' }) => {
  switch (name) {
    case 'rocket':
      return <Rocket className={className} />;
    case 'building':
      return <Building2 className={className} />;
    case 'stethoscope':
      return <Stethoscope className={className} />;
    case 'users':
      return <Users className={className} />;
    case 'calendar':
      return <CalendarDays className={className} />;
    case 'file-text':
      return <FileText className={className} />;
    case 'clipboard-list':
      return <ClipboardList className={className} />;
    case 'layout-dashboard':
      return <LayoutDashboard className={className} />;
    case 'globe':
      return <Globe className={className} />;
    case 'shield':
      return <ShieldCheck className={className} />;
    case 'life-buoy':
    default:
      return <LifeBuoy className={className} />;
  }
};
