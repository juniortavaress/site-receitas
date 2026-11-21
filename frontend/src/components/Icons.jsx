const base = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };

export const HeartIcon = ({ filled, size = 20, width = 1.8 }) => (
  <svg {...base} width={size} height={size} viewBox="0 0 24 24" strokeWidth={width} fill={filled ? 'currentColor' : 'none'}>
    <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
  </svg>
);

export const PlusIcon = () => (
  <svg {...base} width="20" height="20" viewBox="0 0 24 24" strokeWidth="2.2"><path d="M12 5v14M5 12h14" /></svg>
);

export const SearchIcon = ({ size = 20 }) => (
  <svg {...base} width={size} height={size} viewBox="0 0 24 24" strokeWidth="2" stroke="#7A6450">
    <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
  </svg>
);

export const CartIcon = ({ size = 22 }) => (
  <svg {...base} width={size} height={size} viewBox="0 0 24 24" strokeWidth="1.8">
    <path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L20 8H6.2" />
    <circle cx="9" cy="20" r="1.3" /><circle cx="17" cy="20" r="1.3" />
  </svg>
);

export const BookIcon = () => (
  <svg {...base} width="22" height="22" viewBox="0 0 24 24" strokeWidth="1.8">
    <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" /><path d="M5 17a3 3 0 0 1 3-3h11" />
  </svg>
);

export const GridIcon = () => (
  <svg {...base} width="22" height="22" viewBox="0 0 24 24" strokeWidth="1.8">
    <rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" />
    <rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" />
  </svg>
);

export const CloseIcon = () => (
  <svg {...base} width="18" height="18" viewBox="0 0 24 24" strokeWidth="2"><path d="M6 6l12 12M18 6 6 18" /></svg>
);

export const ShareIcon = () => (
  <svg {...base} width="18" height="18" viewBox="0 0 24 24" strokeWidth="2">
    <circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" />
    <path d="m8.2 10.8 7.6-4.4M8.2 13.2l7.6 4.4" />
  </svg>
);

export const CopyIcon = () => (
  <svg {...base} width="18" height="18" viewBox="0 0 24 24" strokeWidth="2">
    <rect x="8" y="8" width="13" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
  </svg>
);

export const CameraIcon = () => (
  <svg {...base} width="40" height="40" viewBox="0 0 24 24" strokeWidth="1.5">
    <path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="4" />
  </svg>
);

export const LinkIcon = ({ size = 18 }) => (
  <svg {...base} width={size} height={size} viewBox="0 0 24 24" strokeWidth="1.8">
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1" />
  </svg>
);

export const PencilIcon =({ size = 18 }) => (
  <svg {...base} width={size} height={size} viewBox="0 0 24 24" strokeWidth="1.8">
    <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" /><path d="m13.5 6.5 4 4" />
  </svg>
);

export const TrashIcon = ({ size = 18 }) => (
  <svg {...base} width={size} height={size} viewBox="0 0 24 24" strokeWidth="1.8">
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3" />
  </svg>
);

export const UploadIcon = ({ size = 18 }) => (
  <svg {...base} width={size} height={size} viewBox="0 0 24 24" strokeWidth="1.8">
    <path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
  </svg>
);

export const AlertIcon = ({ size = 18 }) => (
  <svg {...base} width={size} height={size} viewBox="0 0 24 24" strokeWidth="2">
    <circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5" /><path d="M12 16.6v.1" />
  </svg>
);
