// Icons: the demo's names drawn with lucide, mirrored where they point along the line of reading. Part of the kit (kit.tsx).
import type { LucideIcon } from './icons';
import {
  ArrowLeftRight, ArrowRight, ArrowRightLeft, Ban, BookOpen, Briefcase, Building2, Camera, ChartColumn, Check, ChevronDown, ChevronLeft,
  ChevronRight, ChevronUp, CircleHelp, ClipboardList, Clock, Cloud, CloudCheck, CloudOff, Download, Filter, Flag, Folder, Globe, History,
  House, Image, Inbox, LayoutTemplate, Link, Lock, LockOpen, Printer, Copy, MapIcon, MapPin, MessageCircle, MessageSquareText, Mic, AudioWaveform, Pause, Pencil,
  Play, Plus, QrCode, RotateCcw, Scissors, Search, Settings, Share2, SkipForward, Sparkles, Square, Star, StickyNote,
  ThumbsUp, Trash2, Undo2, Redo2, Upload, User, Users, Video, Volume2, Workflow, X, Bell, Headphones, Layers, Info,
  ArrowLeft, ArrowUp, ArrowDown, Send, KeyRound, List, Smartphone, GripVertical, SlidersHorizontal, CircleCheck, TriangleAlert,
  ChevronsUpDown, CloudAlert, CloudDownload, FileText, Eye, EyeOff, Menu, Bug, Lightbulb, Ellipsis, MessageCirclePlus, Reply, Ear, Pointer
} from './icons';
import { ActivityIndicator, View } from 'react-native';
import { isRtl } from '../i18n';
import { C } from './theme';

/** The demo's icon names, drawn with lucide. */
const ICONS = {
  arrowR: ArrowRight, assign: ClipboardList, block: Ban, book: BookOpen, building: Building2, camera: Camera, chat: MessageCircle,
  chatDots: MessageSquareText, check: Check, clock: Clock, close: X, cloud: Cloud, cut: Scissors, down: ChevronDown,
  download: Download, edit: Pencil, filter: Filter, flag: Flag, flow: Workflow, folder: Folder, globe: Globe,
  help: CircleHelp, history: History, home: House, left: ChevronLeft, link: Link, lock: Lock, unlocked: LockOpen, print: Printer, copy: Copy, map: MapIcon, media: Image,
  mic: Mic, note: StickyNote, notif: Bell, pause: Pause, people: Users, place: MapPin, play: Play, plus: Plus,
  progress: ChartColumn, qr: QrCode, restart: RotateCcw, right: ChevronRight, search: Search, settings: Settings,
  share: Share2, skip: SkipForward, sound: Volume2, sparkle: Sparkles, star: Star, stop: Square, swap: ArrowLeftRight, nearby: ArrowRightLeft,
  template: LayoutTemplate, thumbUp: ThumbsUp, trash: Trash2, undo: Undo2, redo: Redo2, up: ChevronUp, arrowUp: ArrowUp, arrowDown: ArrowDown, upload: Upload, user: User, video: Video,
  work: Briefcase, inbox: Inbox, listen: Headphones, layers: Layers, info: Info, onPhone: CloudCheck, notOnPhone: CloudOff, cloudAlert: CloudAlert, cloudDown: CloudDownload,
  arrowL: ArrowLeft, send: Send, key: KeyRound, list: List, phone: Smartphone, grip: GripVertical, handle: Menu, sliders: SlidersHorizontal, done: CircleCheck,
  warning: TriangleAlert, join: ChevronsUpDown, file: FileText, more: Ellipsis,
  // Show here / Hide here on a passage's helps (demo ADR-042).
  eye: Eye, eyeOff: EyeOff,
  // Feedback from help mode: a problem, an idea (decisions.md 145).
  bug: Bug, idea: Lightbulb,
  // A note on what a check shows, and an answer to one (decisions.md 149).
  noteOn: MessageCirclePlus, reply: Reply,
  // A finger holding a row: hold to add a note (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md).
  hold: Pointer,
  // A part tried in Clean up and kept as recorded (decision 179).
  ear: Ear,
  // A shared word that is only said, in a language with no writing (docs/decisions/2026-12-03-shared-key-words-are-recorded.md).
  wave: AudioWaveform
} satisfies Record<string, LucideIcon>;
export type IconName = keyof typeof ICONS;

/** Icons that point along the line of reading, so right to left mirrors them (media controls stay as they are). */
const MIRRORED = new Set<IconName>(['arrowR', 'arrowL', 'left', 'right', 'send', 'undo', 'redo']);

export function Ico(props: { name: IconName; size?: number; color?: string; strokeWidth?: number; fill?: string }) {
  const Icon = ICONS[props.name];
  const icon = <Icon size={props.size ?? 20} color={props.color ?? C.dark} strokeWidth={props.strokeWidth ?? 2.2} {...(props.fill ? { fill: props.fill } : {})} />;
  return isRtl() && MIRRORED.has(props.name) ? <View style={{ transform: [{ scaleX: -1 }] }}>{icon}</View> : icon;
}

/**
 * A player's Play or Pause, or a spinner while the sound is being got ready
 * (its copy at even loudness, a download): Pause shows only once it plays
 * (decision 182, amended 2026-11-04).
 */
export function PlayGlyph(props: { playing: boolean; loading?: boolean; size?: number; color?: string; strokeWidth?: number; fill?: string }) {
  const size = props.size ?? 20;
  if (props.loading) {
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="small" color={props.color ?? C.dark} style={size < 20 ? { transform: [{ scale: Math.max(0.6, (size + 4) / 20) }] } : undefined} />
      </View>
    );
  }
  return <Ico name={props.playing ? 'pause' : 'play'} size={size} {...(props.color ? { color: props.color } : {})} {...(props.strokeWidth ? { strokeWidth: props.strokeWidth } : {})} {...(props.fill ? { fill: props.fill } : {})} />;
}
