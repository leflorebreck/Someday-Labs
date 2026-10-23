// Obsidian icon set — uniform 1.5px stroke, 24px grid, currentColor.
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;

function Icon({ paths, ...props }: P & { paths: string | string[] }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      {(Array.isArray(paths) ? paths : [paths]).map((p, i) => <path key={i} d={p} />)}
    </svg>
  );
}

export const ISelect = (p: P) => <Icon paths="M4 3l7.5 17 2.2-7.3L21 10.5 4 3z" {...p} />;
export const IMove = (p: P) => <Icon paths={['M12 3v18M3 12h18', 'M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l2.5 2.5']} {...p} />;
export const IRotate = (p: P) => <Icon paths={['M20 12a8 8 0 1 1-2.34-5.66', 'M18 2v4h-4']} {...p} />;
export const IScale = (p: P) => <Icon paths={['M4 20L20 4', 'M20 4h-6m6 0v6', 'M4 20h6m-6 0v-6']} {...p} />;
export const IAdd = (p: P) => <Icon paths="M12 5v14M5 12h14" {...p} />;
export const IDuplicate = (p: P) => <Icon paths={['M8 8h12v12H8z', 'M4 16V4h12']} {...p} />;
export const IDelete = (p: P) => <Icon paths={['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13']} {...p} />;
export const IReset = (p: P) => <Icon paths={['M4 10a8 8 0 1 1 2 6', 'M4 10l-2-3m2 3l3-1']} {...p} />;
export const ILock = (p: P) => <Icon paths={['M6 11V7a6 6 0 0 1 12 0v4', 'M5 11h14v9H5z']} {...p} />;
export const IEye = (p: P) => <Icon paths={['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z', 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0']} {...p} />;
export const IEyeOff = (p: P) => <Icon paths={['M4 4l16 16', 'M9.9 5.2A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.3 3.9M6.1 6.7A16.5 16.5 0 0 0 2 12s3.5 7 10 7a9.6 9.6 0 0 0 3.2-.5']} {...p} />;
export const IUndo = (p: P) => <Icon paths={['M9 14L4 9l5-5', 'M4 9h10a6 6 0 0 1 0 12h-3']} {...p} />;
export const IRedo = (p: P) => <Icon paths={['M15 14l5-5-5-5', 'M20 9H10a6 6 0 0 0 0 12h3']} {...p} />;
export const IShare = (p: P) => <Icon paths={['M12 3v12', 'M8 7l4-4 4 4', 'M5 13v7h14v-7']} {...p} />;
export const ISave = (p: P) => <Icon paths={['M4 4h12l4 4v12H4z', 'M8 4v6h8V4', 'M8 20v-6h8v6']} {...p} />;
export const IDetails = (p: P) => <Icon paths={['M4 8h10M18 8h2M4 16h2M10 16h10', 'M14 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM6 14a2 2 0 1 0 0 4 2 2 0 0 0 0-4z']} {...p} />;
export const IBack = (p: P) => <Icon paths="M15 5l-7 7 7 7" {...p} />;
export const IPlay = (p: P) => <Icon paths="M7 5l12 7-12 7z" {...p} />;
export const IPause = (p: P) => <Icon paths={['M7 5v14', 'M17 5v14']} {...p} />;
export const IReplay = (p: P) => <Icon paths={['M4 10a8 8 0 1 1 2 6', 'M4 10l-2-3m2 3l3-1', 'M10 9l6 3-6 3z']} {...p} />;
export const IFrame = (p: P) => <Icon paths={['M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5']} {...p} />;
export const ICompare = (p: P) => <Icon paths="M7 8l-4 4 4 4M17 8l4 4-4 4M3 12h18" {...p} />;
export const IDownload = (p: P) => <Icon paths={['M12 3v12', 'M8 11l4 4 4-4', 'M5 20h14']} {...p} />;
export const IClose = (p: P) => <Icon paths="M6 6l12 12M18 6L6 18" {...p} />;
export const ICheck = (p: P) => <Icon paths="M5 12l5 5L20 7" {...p} />;
export const IWarn = (p: P) => <Icon paths={['M12 3l10 18H2z', 'M12 10v5', 'M12 18h.01']} {...p} />;
export const IMic = (p: P) => <Icon paths={['M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z', 'M5 11a7 7 0 0 0 14 0', 'M12 18v3']} {...p} />;
export const ICommand = (p: P) => <Icon paths="M6 15a3 3 0 1 0 3-3v-2a3 3 0 1 0-3 3h2zm12 0a3 3 0 1 1-3-3v-2a3 3 0 1 1 3 3h-2zM9 9h6v6H9z" {...p} />;
export const ICamera = (p: P) => <Icon paths={['M4 8h3l2-3h6l2 3h3v11H4z', 'M12 12m-3.5 0a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0']} {...p} />;
export const IBranch = (p: P) => <Icon paths={['M6 3v6a3 3 0 0 0 3 3h9', 'M6 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM6 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM6 14v-4']} {...p} />;
export const IHome = (p: P) => <Icon paths={['M4 11l8-7 8 7', 'M6 10v10h12V10']} {...p} />;
export const ILibrary = (p: P) => <Icon paths={['M4 4h5v16H4zM10 4h5v16H4zM16 4h4v16h-4z']} {...p} />;
export const IScrub = (p: P) => <Icon paths="M8 6l-4 6 4 6M16 6l4 6-4 6" {...p} />;
export const ITarget = (p: P) => <Icon paths={['M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', 'M12 1v3M12 20v3M1 12h3M20 12h3']} {...p} />;
export const IRaise = (p: P) => <Icon paths={['M4 18l5-8 4 5 3-4 4 7H4z', 'M12 2v5m-2-2l2-2 2 2']} {...p} />;
export const ILower = (p: P) => <Icon paths={['M4 18l5-8 4 5 3-4 4 7H4z', 'M12 7V2m-2 3l2 2 2-2']} {...p} />;
export const ILake = (p: P) => <Icon paths={['M2 14c2-2 4-2 6 0s4 2 6 0 4-2 6 0', 'M2 19c2-2 4-2 6 0s4 2 6 0 4-2 6 0', 'M8 4a4 4 0 0 1 8 0']} {...p} />;
export const IRegion = (p: P) => <Icon paths={['M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z', 'M12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z']} {...p} />;
export const IPeers = (p: P) => <Icon paths={['M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M2 20c0-3.3 3.1-5.5 7-5.5s7 2.2 7 5.5', 'M16 8.5a2.5 2.5 0 1 0 0-5', 'M17.5 14.8c2.3.7 4 2.3 4 4.7']} {...p} />;
