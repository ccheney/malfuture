/// <reference types="vite/client" />

declare module '*.vert?raw' {
  const src: string;
  export default src;
}

declare module '*.frag?raw' {
  const src: string;
  export default src;
}

declare module '*.glsl?raw' {
  const src: string;
  export default src;
}

// Web Platform experimental / bleeding-edge browser APIs (WebMCP, Prompt/Translation AI,
// HTML-in-Canvas, HDR WebGL2, Keyboard Lock, Compute Pressure, Offline Speech, Popover Hints)
interface WebMcpToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  consequentialHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

interface WebMcpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: WebMcpToolAnnotations;
  execute: (args: Record<string, unknown>, client?: unknown) => unknown | Promise<unknown>;
}

interface ModelContextLike {
  registerTool?: (def: WebMcpToolDefinition, opts?: { signal?: AbortSignal }) => void;
  unregisterTool?: (name: string) => void;
  provideContext?: (ctx: { tools: WebMcpToolDefinition[] }) => void;
  clearContext?: () => void;
}

interface Document {
  modelContext?: ModelContextLike;
  interestFor?: unknown;
  ariaNotify?: (text: string, opts?: { priority?: 'normal' | 'high' }) => void;
}

interface Element {
  interestForElement?: Element | null;
  moveBefore?: (node: Node, child: Node | null) => void;
}

interface HTMLElement {
  interestForElement?: Element | null;
}

interface WebGL2RenderingContext {
  texElementSubImage2D?: (
    target: number,
    level: number,
    xoffset: number,
    yoffset: number,
    format: number,
    type: number,
    element: HTMLElement
  ) => void;
  drawingBufferStorage?: (sizedFormat: number, width: number, height: number) => void;
  drawingBufferColorSpace?: string;
  unpackColorSpace?: string;
}

interface AudioPlaybackStatsLike {
  readonly fallbackFramesEvents?: number;
  readonly fallbackFramesDuration?: number;
  readonly averageLatency?: number;
  readonly minimumLatency?: number;
  readonly maximumLatency?: number;
  readonly totalFramesDuration?: number;
  readonly renderCapacity?: number;
}

interface AudioContextOptions {
  renderSizeHint?: 'default' | 'hardware' | number;
}

interface AudioContext {
  readonly playbackStats?: AudioPlaybackStatsLike;
  readonly renderQuantumSize?: number;
}

interface KeyboardLockLike {
  lock?: (keyCodes?: string[]) => Promise<void>;
  unlock?: () => void;
}

interface Navigator {
  keyboard?: KeyboardLockLike;
  modelContext?: ModelContextLike;
}

interface LanguageModelSessionLike {
  prompt: (input: string, options?: Record<string, unknown>) => Promise<string>;
  destroy?: () => void;
  clone?: () => Promise<LanguageModelSessionLike>;
}

interface LanguageModelStaticLike {
  availability?: (options?: Record<string, unknown>) => Promise<string>;
  create?: (options?: Record<string, unknown>) => Promise<LanguageModelSessionLike>;
  params?: () => Promise<Record<string, unknown>>;
}

interface LanguageDetectorInstanceLike {
  detect: (text: string) => Promise<Array<{ detectedLanguage: string; confidence: number }>>;
  destroy?: () => void;
}

interface TranslatorInstanceLike {
  translate: (text: string) => Promise<string>;
  destroy?: () => void;
}

interface PressureRecordLike {
  state: 'nominal' | 'fair' | 'serious' | 'critical';
  source: string;
  time: number;
}

interface PressureObserverLike {
  observe: (source: string, options?: { sampleInterval?: number }) => Promise<void>;
  disconnect: () => void;
}

interface SpeechRecognitionPhraseLike {
  phrase: string;
  boost?: number;
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  processLocally?: boolean;
  phrases?: SpeechRecognitionPhraseLike[];
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((ev: any) => void) | null;
  onerror: ((ev: any) => void) | null;
  onend: ((ev: any) => void) | null;
  onstart?: ((ev: any) => void) | null;
}

declare var LanguageModel: LanguageModelStaticLike | undefined;
declare var LanguageDetector:
  | {
      availability?: (options?: Record<string, unknown>) => Promise<string>;
      create?: (options?: Record<string, unknown>) => Promise<LanguageDetectorInstanceLike>;
    }
  | undefined;
declare var Translator:
  | {
      availability?: (options?: Record<string, unknown>) => Promise<string>;
      create?: (options?: Record<string, unknown>) => Promise<TranslatorInstanceLike>;
    }
  | undefined;
declare var PressureObserver:
  | (new (callback: (records: PressureRecordLike[]) => void) => PressureObserverLike)
  | undefined;
declare var SpeechRecognition: (new () => SpeechRecognitionLike) | undefined;
declare var webkitSpeechRecognition: (new () => SpeechRecognitionLike) | undefined;
declare var SpeechRecognitionPhrase: (new (phrase: string, boost?: number) => SpeechRecognitionPhraseLike) | undefined;
declare var ResizeObserver: typeof window extends { ResizeObserver: infer R } ? R : any;
declare const __MALFUTURE_BUILD_ID__: string | undefined;
declare const __MALFUTURE_BUNDLE_LOCALE__: string | undefined;
declare const __MALFUTURE_VERSION__: string | undefined;
/** True in builds made while `CAMPAIGN_ENABLED` is false. Code behind it is left out of them. */
declare var __MALFUTURE_NO_CAMPAIGN__: boolean | undefined;
