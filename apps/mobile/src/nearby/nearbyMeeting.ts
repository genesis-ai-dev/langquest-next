import { meetingAfter, meetingOver, meetingStarted, type Meeting, type MeetingHeard } from './meetingModel';

/**
 * The meeting on this phone now (`meetingModel`), or null: turned on and off by the Meeting switch on Share nearby, and
 * off by itself once it is over (`meetingOver`), checked at its time, as the shared room ticks and as LangQuest comes
 * back to the front (useNearbyWhileOpen). In memory only, for the whole app: closing LangQuest ends it, and so does a
 * cover or another person signing in (shell/NearbyWhileOpen.native.tsx). Its room runs only where the organization has
 * `nearby`, as Automatically's does.
 */

let meeting: Meeting | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: Meeting | null): void {
  if (next === meeting) return;
  meeting = next;
  if (timer) clearTimeout(timer);
  timer = null;
  // Checked again at its time; a session under way is checked as it ends.
  if (next && !next.sharing) timer = setTimeout(() => checkMeeting(), Math.max(0, next.until - Date.now()) + 50);
  for (const hear of [...listeners]) hear();
}

/** The meeting now, or null. The same object until it changes. */
export function meetingNow(): Meeting | null {
  return meeting;
}

/** Be told each change. Returns the unsubscribe. */
export function onMeeting(hear: () => void): () => void {
  listeners.add(hear);
  return () => { listeners.delete(hear); };
}

/** The Meeting switch: on begins a meeting of `NEARBY_MEETING_MS` from now; off ends it. */
export function setMeeting(on: boolean, now = Date.now()): void {
  set(on ? meeting ?? meetingStarted(now) : null);
}

/** What the room says: a session begun or ended, or the room stopped. Nothing without a meeting. */
export function meetingHeard(e: MeetingHeard, now = Date.now()): void {
  if (meeting) set(meetingAfter(meeting, e, now));
  checkMeeting(now);
}

/** Ends a meeting that is over now. */
export function checkMeeting(now = Date.now()): void {
  if (meetingOver(meeting, now)) set(null);
}
