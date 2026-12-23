export interface Rect { x: number; y: number; w: number; h: number }
export interface Point { x: number; y: number }

export type CaptureMode = 'all' | 'region' | 'window' | 'full' | 'last' | 'multi' | 'freehand' | 'scroll' | 'panoramic' | 'text' | 'color' | 'timelapse' | 'steps' | 'video' | 'webcam';
export type AfterCapture = 'editor' | 'clipboard' | 'file' | 'library';
export interface CaptureRequest {
  mode: CaptureMode;
  delay?: number;
  cursor?: boolean;
  after?: AfterCapture;
  /** Fixed selection size in pixels. */
  size?: { w: number; h: number };
  /** Scrolling direction for `scroll` and `panoramic`. */
  axis?: 'y' | 'x';
  /** Time-lapse settings. */
  every?: number;
  count?: number;
}
export interface Preset extends CaptureRequest { id: string; name: string; hotkey: string }

/** A window as the native helper sees it, in physical pixels on Windows and Linux. */
export interface NativeWindow extends Rect { id: string; title: string; app: string }
export interface CaptureInfo { title?: string; app?: string; os?: string; width: number; height: number }

export type ObjType = 'arrow' | 'line' | 'rect' | 'ellipse' | 'shape' | 'pen' | 'highlight' | 'text' | 'callout' | 'step' | 'stamp' | 'blur' | 'magnify' | 'spotlight' | 'image';
export interface Style {
  stroke: string;
  fill: string;
  width: number;
  opacity: number;
  shadow: boolean;
  dash?: boolean;
  /** Line endings. */
  head?: 'none' | 'end' | 'both' | 'dot';
  size?: number;
  bold?: boolean;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  color?: string;
  radius?: number;
  font?: string;
}
export interface Obj extends Rect {
  id: string;
  type: ObjType;
  style: Style;
  rot?: number;
  text?: string;
  /** Pen points relative to x, y; callout tail and line bend use the first point. */
  pts?: Point[];
  /** Step number. */
  n?: number;
  /** Stamp or shape name. */
  kind?: string;
  mode?: 'blur' | 'pixel' | 'solid';
  strength?: number;
  asset?: string;
  /** Marks the captured pointer, so that it can be hidden or restored. */
  cursor?: boolean;
  zoom?: number;
}
export type Edge = 'none' | 'torn' | 'wave' | 'saw' | 'fade';
export interface Effects {
  border: number;
  borderColor: string;
  radius: number;
  shadow: number;
  padding: number;
  background: string;
  edges: { t: Edge; r: Edge; b: Edge; l: Edge };
}
export interface Doc {
  v: 1;
  w: number;
  h: number;
  /** Asset with the pixels under every object, or null for an empty canvas. */
  base: string | null;
  bg: string;
  objects: Obj[];
  fx: Effects;
}
export const NO_FX: Effects = { border: 0, borderColor: '#1c2024', radius: 0, shadow: 0, padding: 0, background: '', edges: { t: 'none', r: 'none', b: 'none', l: 'none' } };

export interface GuideStep { id: string; image: string | null; w: number; h: number; click: Point | null; title: string; note: string }
export interface Guide { v: 1; title: string; intro: string; steps: GuideStep[] }

/** One piece of the video timeline. Images carry `dur`; videos carry `in` and `out`. */
export interface Clip { id: string; src: string; kind: 'video' | 'image'; in: number; out: number; mute?: boolean }
export interface VideoProject { v: 1; clips: Clip[]; narration?: string | null }

export type ItemType = 'image' | 'video' | 'guide';
export interface Item {
  id: string;
  type: ItemType;
  title: string;
  created: number;
  updated: number;
  tags: string[];
  favorite: boolean;
  w: number;
  h: number;
  duration?: number;
  app?: string;
  source?: string;
  os?: string;
  mode?: string;
  /** Text found in the image, for the library search. */
  ocr?: string;
  /** Media file name inside the item folder. */
  file?: string;
}

export interface QuickStyle { id: string; name: string; type: ObjType; style: Style; kind?: string }
export interface RecorderSettings {
  fps: 15 | 30 | 60;
  quality: 'high' | 'medium' | 'low';
  mic: boolean;
  micId: string;
  system: boolean;
  cam: boolean;
  camId: string;
  camShape: 'circle' | 'rounded' | 'square';
  camSize: number;
  camCorner: 'tl' | 'tr' | 'bl' | 'br';
  camBlur: boolean;
  highlight: boolean;
  clicks: boolean;
  countdown: number;
}
export interface Settings {
  lang: 'es' | 'en';
  theme: 'system' | 'light' | 'dark';
  libraryDir: string;
  exportDir: string;
  format: 'png' | 'jpg' | 'webp';
  jpgQuality: number;
  nameTemplate: string;
  after: AfterCapture;
  copyAlways: boolean;
  cursor: boolean;
  tray: boolean;
  startup: boolean;
  sound: boolean;
  autoOcr: boolean;
  /** Look for new versions once a day. */
  updates: boolean;
  presets: Preset[];
  styles: QuickStyle[];
  palette: string[];
  recorder: RecorderSettings;
}

export interface Update { version: string; url: string }

export interface OverlayInit {
  mode: CaptureMode;
  lang: 'es' | 'en';
  display: Rect;
  scale: number;
  w: number;
  h: number;
  pixels: Uint8Array;
  /** Windows on this display, top first, in overlay coordinates. */
  windows: (Rect & { title: string; app: string })[];
  size?: { w: number; h: number };
  hasCursorHere: boolean;
  last: Rect | null;
}
export interface OverlayResult {
  action: 'image' | 'text' | 'color' | 'video' | 'scroll' | 'panoramic' | 'timelapse';
  /** In physical pixels of the display. */
  rect: Rect;
  png?: Uint8Array;
  w?: number;
  h?: number;
  color?: string;
  title?: string;
  app?: string;
}
export interface RecordTarget { sourceId: string; rect: Rect; display: Rect; scale: number; full: boolean; title?: string }
