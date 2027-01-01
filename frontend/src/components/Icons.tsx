import type { ReactNode } from 'react';

type IconShape = ReactNode;

/**
 * Small, dependency-free Lucide-inspired icon set for SmartDMS.
 * Uses inline SVG so the navigation works in fully offline/LAN deployments.
 */
const icons: Record<string, IconShape> = {
  Overview: <><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="11" width="7" height="10" rx="1.5" /><rect x="3" y="14" width="8" height="7" rx="1.5" /></>,
  'Dak Register': <><path d="M4 4h16v17H4z" /><path d="M8 2v4M16 2v4M4 9h16M8 13h3M8 17h6" /></>,
  Documents: <><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M13 2v7h7M8 13h8M8 17h8" /></>,
  'Search & OCR': <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5M8 10h5M10.5 7.5v5" /><path d="M3 3h3M3 3v3M21 3h-3M21 3v3M3 21h3M3 21v-3" /></>,
  'Office Files': <><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2h6.5A2.5 2.5 0 0 1 21 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" /><path d="M3 10h18" /></>,
  'Drafts & Notes': <><path d="M12 20H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9l5 5v3" /><path d="M14 3v5h5M8 13h5M8 17h3" /><path d="m15 17 5-5 2 2-5 5-3 1z" /></>,
  'Work Tasks': <><rect x="4" y="4" width="16" height="17" rx="2" /><path d="M9 4V2h6v2M8 10h8M8 14h8M8 18h5" /><path d="m2 10 1.5 1.5L6 9" /></>,
  Approvals: <><path d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9l-6-6z" /><path d="M15 3v6h6M7.5 14l2.5 2.5 5-5" /></>,
  Dispatch: <><path d="m22 2-7 20-4-9-9-4z" /><path d="M22 2 11 13" /></>,
  Reports: <><path d="M3 3v18h18" /><path d="m7 14 4-4 3 3 6-7" /><path d="M16 6h4v4" /></>,
  'Miscellaneous Tables': <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M3 15h18M9 3v18M15 3v18" /></>,
  Contacts: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 5.5a3.5 3.5 0 0 1 0 6.8M17 14a5.5 5.5 0 0 1 4.5 5.5" /></>,
  'Users & Sections': <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
  'Audit Trail': <><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></>,
  'Master Data': <><ellipse cx="12" cy="5" rx="8.5" ry="3" /><path d="M3.5 5v7c0 1.7 3.8 3 8.5 3s8.5-1.3 8.5-3V5M3.5 12v7c0 1.7 3.8 3 8.5 3s8.5-1.3 8.5-3v-7" /></>,
  Shield: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z" /><path d="m9 12 2 2 4-4" /></>,
  Close: <><path d="m18 6-12 12M6 6l12 12" /></>,
};

export function Icon({ name, className = '' }: { name: string; className?: string }): ReactNode {
  const shape = icons[name] ?? <><circle cx="12" cy="12" r="8" /><path d="M12 8v8M8 12h8" /></>;

  return (
    <span aria-hidden="true" className={`icon ${className}`}>
      <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false">
        {shape}
      </svg>
    </span>
  );
}
