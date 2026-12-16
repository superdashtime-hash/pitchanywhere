import type { Clip } from '@/lib/form/clip';

export interface Look {
  frame: number;
  joints: number[];
  good: boolean;
  from?: 'front' | 'side';
  /** Changes with every request, so the same moment can be asked for twice. */
  key: number;
}

export interface FormViewerProps {
  clip: Clip;
  /** A moment to jump to. */
  look: Look | null;
  /** Joints that leave a trail behind them. */
  trail: number[];
  moments: { label: string; frame: number }[];
}

/** The 3D view is drawn by the web page; the Android app shows that page (see FormStudio.tsx). */
export function FormViewer(_: FormViewerProps) {
  return null;
}
