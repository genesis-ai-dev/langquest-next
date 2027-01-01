/**
 * The page's parts, in the order page.ts puts them in its one style element and its one script. The order is part
 * of the code: a later style rule wins over an earlier one, and every script part runs in one script with page.ts's
 * own helpers (esc, num, api…) and the names the parts before it declare, so a part comes after what it uses. A new
 * page*.ts part adds its CSS and its LOGIC and SCRIPT here, where they belong in that order.
 */
import { BASE_CSS } from './pageBase';
import { OPS_SCRIPT } from './pageOps';
import { SCORE_CSS, SCORE_SCRIPT } from './pageScore';
import { VIDEO_CSS, VIDEO_LOGIC, VIDEO_SCRIPT } from './pageVideos';
import { CODE_CSS, CODE_LOGIC, CODE_SCRIPT } from './pageCode';
import { EXPO_LOGIC, EXPO_SCRIPT } from './pageExpo';
import { LISTS_CSS, LISTS_LOGIC, LISTS_SCRIPT } from './pageLists';
import { METERS_CSS, METERS_LOGIC, METERS_SCRIPT } from './pageMeters';
import { HOVER_CSS, HOVER_LOGIC, HOVER_SCRIPT } from './pageHover';
import { REF_CSS, REF_LOGIC, REF_SCRIPT } from './pageRefs';
import { START_CSS, START_LOGIC, START_SCRIPT } from './pageStart';
import { WAITS_CSS, WAITS_LOGIC, WAITS_SCRIPT } from './pageWaits';
import { IT_CSS, IT_LOGIC, IT_SCRIPT } from './pageIssueTable';
import { NOW_CSS, NOW_LOGIC, NOW_SCRIPT } from './pageNow';
import { SYSTEMS_CSS, SYSTEMS_LOGIC, SYSTEMS_SCRIPT } from './pageSystems';
import { WAY_CSS, WAY_LOGIC, WAY_WORDS, WHO } from './wayWords';
import { HOMES, HOMES_CSS, HOMES_LOGIC, HOMES_SCRIPT } from './pageHomes';
import { ICONS, MENU_SCRIPT, SHELL_CSS, SHELL_LOGIC, SHELL_SCRIPT } from './pageShell';
import { QUESTIONS_CSS, QUESTIONS_LOGIC, QUESTIONS_SCRIPT } from './pageQuestions';
import { OVERVIEW_CSS, OVERVIEW_LOGIC, OVERVIEW_SCRIPT } from './pageOverview';
import { SYSMAP_CSS, SYSMAP_LOGIC, SYSMAP_SCRIPT } from './pageSysMap';
import { FIX_CSS, FIX_LOGIC, FIX_SCRIPT } from './pageFixes';
import { RESOLVE_CSS, RESOLVE_LOGIC, RESOLVE_SCRIPT } from './pageResolve';
import { PICTURE_CSS } from './pageCardPicture';
import { ISSUE_CSS, ISSUE_LOGIC, ISSUE_SCRIPT } from './pageIssues';
import { REPORT_CSS, REPORT_LOGIC, REPORT_MARKS_SCRIPT, REPORT_SCRIPT } from './pageReports';
import { TEAM_EMAILS_CSS, TEAM_EMAILS_LOGIC, TEAM_EMAILS_SCRIPT } from './pageTeamEmails';
import { RESEARCH_CSS, RESEARCH_LOGIC, RESEARCH_SCRIPT } from './pageResearch';
import { ROADMAP_CSS, ROADMAP_LOGIC, ROADMAP_SCRIPT } from './pageRoadmap';
import { AGENT_SESSIONS_CSS, AGENT_SESSIONS_LOGIC, AGENT_SESSIONS_SCRIPT } from './pageAgentSessions';
import { HELP_RECORDINGS_CSS, HELP_RECORDINGS_LOGIC } from './pageHelpRecordings';
import { IX_CSS, IX_LOGIC, IX_SCRIPT } from './pageIssueList';
import { RESEARCH_TEAM } from './researchTeam';
import { CARD_CSS, CARD_LOGIC, CARD_SCRIPT } from './pageCards';
import { MERGE_CHECK_CSS, MERGE_CHECK_LOGIC, MERGE_CHECK_SCRIPT } from './pageMergeChecks';
import { HOLD_CSS } from './pageHold';
import { MORE_CSS } from './pageMore';
import { SEND_CSS, SEND_LOGIC, SEND_SCRIPT } from './pageSends';
import { STEPS_CSS } from './pageSteps';
import { LIVE_CSS } from './pageLive';
import { TRACK_CSS } from './pageTrack';
import { ASK_CSS, ASK_LOGIC, ASK_SCRIPT } from './pageAsk';
import { LIMIT_CSS, LIMIT_LOGIC, LIMIT_SCRIPT } from './pageLimit';
import { MINE_CSS, MINE_LOGIC, MINE_SCRIPT } from './pageMine';
import { SUMMARY_CSS, SUMMARY_LOGIC, SUMMARY_SCRIPT } from './pageSummary';
import { BLOCKS_CSS, BLOCKS_LOGIC, BLOCKS_SCRIPT, WIDTH_CSS } from './pageBlocks';
import { LOADING_CSS, LOADING_SCRIPT } from './pageLoading';
import { GROWTH_CSS, GROWTH_LOGIC, GROWTH_SCRIPT } from './pageGrowth';
import { UPLOADS_CSS, UPLOADS_LOGIC, UPLOADS_SCRIPT } from './pageUploads';
import { RLINE_CSS, RLINE_LOGIC } from './pageReleaseLine';
import { RLINE_SCRIPT } from './pageReleaseLineDraw';
import { RLERR_CSS, RLERR_SCRIPT } from './pageReleaseLineErr';
import { IL_CSS, IL_LOGIC, IL_SCRIPT } from './pageIssueLine';
import { FLOW_CSS, FLOW_LOGIC, FLOW_SCRIPT } from './pageFlow';
import { PLAN_CSS, PL_LOGIC, PL_SCRIPT } from './pagePlanLine';
import { LN_CSS, LN_LOGIC, LN_SCRIPT } from './pageLine';
import { RSL_CSS, RSL_LOGIC, RSL_SCRIPT } from './pageLineResearch';
import { VL_CSS, VL_LOGIC, VL_SCRIPT } from './pageLineVideos';
import { UL_CSS, UL_LOGIC, UL_SCRIPT } from './pageLineUploads';
import { YT_CSS, YT_LOGIC, YT_SCRIPT } from './pageYouTubeUse';
import { SV_CSS, SV_SCRIPT } from './pageStageVideos';
import { VS_CSS, VS_LOGIC, VS_SCRIPT } from './pageVideoStages';
import { WORK_CSS } from './pageWork';
import { SM_CSS, SM_LOGIC, SM_SCRIPT } from './pageStageMap';
import { STAGE_MAP_VERSION } from './generated/stageMapPage';
import { KINDS } from './alertKinds';
import { METRICS } from './sources/history';

/** The style element's parts, in order: the page's own first, then each part's. */
export const CSS_PARTS: readonly string[] = [
  BASE_CSS,
  SHELL_CSS, HOMES_CSS, WAY_CSS, START_CSS, OVERVIEW_CSS, QUESTIONS_CSS, WAITS_CSS, IT_CSS, SYSTEMS_CSS, NOW_CSS, SYSMAP_CSS, FIX_CSS, RESOLVE_CSS, ISSUE_CSS, PICTURE_CSS, MERGE_CHECK_CSS, REPORT_CSS, TEAM_EMAILS_CSS, RESEARCH_CSS, ROADMAP_CSS, AGENT_SESSIONS_CSS, HELP_RECORDINGS_CSS, IX_CSS,
  CARD_CSS, HOLD_CSS, SUMMARY_CSS, BLOCKS_CSS, UPLOADS_CSS, GROWTH_CSS, WIDTH_CSS, LISTS_CSS, CODE_CSS, METERS_CSS, VIDEO_CSS, SCORE_CSS, HOVER_CSS, REF_CSS, MORE_CSS,
  SEND_CSS, STEPS_CSS, WORK_CSS, LIVE_CSS, TRACK_CSS, ASK_CSS, MINE_CSS, LOADING_CSS, RLINE_CSS, RLERR_CSS, IL_CSS, FLOW_CSS,
  LN_CSS, RSL_CSS, VL_CSS, UL_CSS, YT_CSS, VS_CSS, LIMIT_CSS, PLAN_CSS, SM_CSS
];

/** A comment line in the script that says what the parts under it are. */
const heading = (what: string) => `// ---- ${what} ----`;
/** Data the parts read, as a constant of the script; `<` is escaped where the data holds text that could close it. */
const constant = (name: string, value: unknown, text = false) => {
  const json = JSON.stringify(value);
  return `const ${name} = ${text ? json.replace(/</g, '\\u003c') : json};`;
};

/**
 * The script's parts after page.ts's own code (its helpers, RENDER, the sections' layout and tooltips) and before
 * its loading and start. Each part's LOGIC (pure functions the tests run too) comes before its SCRIPT.
 */
export const SCRIPT_PARTS: readonly string[] = [
  heading('what a tap shows while it goes and after, and each card\'s record (pageSends.ts)'),
  SEND_LOGIC, SEND_SCRIPT,
  OPS_SCRIPT,
  heading('the Tutorial videos page\'s tabs, cards\' buttons and rows (pageVideos.ts)'),
  VIDEO_LOGIC, SCORE_SCRIPT, VIDEO_SCRIPT,
  '',
  heading('the start page, each section\'s numbers over a range, and the detail panel (pageStart.ts)'),
  constant('METRIC', METRICS, true),
  // The words for each answer of the one rule (server/issueWay.ts), before every page that reads them.
  constant('WAY_WORDS', WAY_WORDS, true), constant('WHO', WHO), WAY_LOGIC, START_LOGIC, START_SCRIPT,
  heading('the menu and the top line (pageShell.ts), and the Overview (pageOverview.ts)'),
  constant('HOMES', HOMES), constant('SHAPES', ICONS, true),
  HOMES_LOGIC, HOMES_SCRIPT, SHELL_LOGIC, SHELL_SCRIPT, OVERVIEW_LOGIC, OVERVIEW_SCRIPT,
  heading('your questions: one list of what waits for a person\'s answer (pageQuestions.ts)'),
  QUESTIONS_LOGIC, QUESTIONS_SCRIPT, WAITS_LOGIC, WAITS_SCRIPT, IT_LOGIC, SYSTEMS_LOGIC, NOW_LOGIC,
  heading('the map of the videos and the issues, which a person can change (pageStageMap.ts, apps/admin/map)'),
  constant('STAGE_MAP_VERSION', STAGE_MAP_VERSION), constant('WORK_CSS', WORK_CSS), constant('SV_CSS', SV_CSS), SV_SCRIPT, SM_LOGIC, SM_SCRIPT,
  heading('each line\'s Linear issue and fix, and the lines resolved (pageFixes.ts)'),
  constant('KINDS', KINDS, true),
  SYSMAP_LOGIC, SYSMAP_SCRIPT, FIX_LOGIC, FIX_SCRIPT,
  heading('Resolved: a line hidden until its problem comes back (pageResolve.ts)'),
  RESOLVE_LOGIC, RESOLVE_SCRIPT,
  heading('what each PR and LAN number is about, in a box over it (pageRefs.ts)'),
  REF_LOGIC, REF_SCRIPT,
  heading('the line "After the merge" on a card: what the after-merge check found (pageMergeChecks.ts)'),
  MERGE_CHECK_LOGIC, MERGE_CHECK_SCRIPT,
  heading('the cards of the User issues page and of a tutorial video\'s questions (pageIssues.ts)'),
  ISSUE_LOGIC, ISSUE_SCRIPT, REPORT_LOGIC, REPORT_MARKS_SCRIPT, REPORT_SCRIPT,
  heading('the grid of the page Emails to the team, and a history in a window (pageTeamEmails.ts)'),
  TEAM_EMAILS_LOGIC, TEAM_EMAILS_SCRIPT,
  heading('the User issues page\'s timeline, and an issue\'s card over it (pageIssueLine.ts)'),
  IL_LOGIC, IL_SCRIPT,
  heading('the agents\' lanes on a user issue\'s card, with each step\'s tokens (pageFlow.ts)'),
  FLOW_LOGIC, FLOW_SCRIPT,
  heading('one timeline for the Research, Tutorial videos and Uploads pages, and a card over it (pageLine.ts and each page\'s pageLine*.ts)'),
  LN_LOGIC, LN_SCRIPT, RSL_LOGIC, RSL_SCRIPT, VL_LOGIC, VL_SCRIPT, UL_LOGIC, UL_SCRIPT,
  heading('the Tutorial videos page\'s tab YouTube use: what Google allows each day and what went up (pageYouTubeUse.ts)'),
  YT_LOGIC, YT_SCRIPT,
  heading('when each stage of the videos works next, and a video in a window (pageVideoStages.ts)'),
  VS_LOGIC, VS_SCRIPT,
  heading('the Research page (pageResearch.ts): the team\'s report, its map and week, and what it found'),
  constant('RESEARCH_TEAM', RESEARCH_TEAM),
  RESEARCH_LOGIC, RESEARCH_SCRIPT, ROADMAP_LOGIC, ROADMAP_SCRIPT,
  heading('the Issues page (pageIssueList.ts): every issue, and one open at the side'),
  IX_LOGIC, IX_SCRIPT,
  heading('the page Agent sessions: each session of the agents that use the app (pageAgentSessions.ts)'),
  AGENT_SESSIONS_LOGIC, AGENT_SESSIONS_SCRIPT,
  heading('the page Help recordings: the weekly job that records help mode\'s new words (pageHelpRecordings.ts)'),
  HELP_RECORDINGS_LOGIC,
  heading('each line as a card on its section\'s page, and the way from the Overview to it (pageCards.ts)'),
  CARD_LOGIC, CARD_SCRIPT,
  heading('Ask Claude on every card and page (pageAsk.ts)'),
  ASK_LOGIC, ASK_SCRIPT,
  LIMIT_LOGIC, LIMIT_SCRIPT,
  heading('Claude\'s replies in the corner, and a claim on each issue (pageMine.ts)'),
  MINE_LOGIC, MINE_SCRIPT,
  heading('the Frontier Claude plan over time, from the top line of every page (pagePlanLine.ts)'),
  PL_LOGIC, PL_SCRIPT,
  heading('each section\'s page: its verdict, numbers with their usual range, lines, and All the details (pageSummary.ts)'),
  SUMMARY_LOGIC, SUMMARY_SCRIPT,
  heading('the blocks of their own some pages show in their summary (pageBlocks.ts)'),
  BLOCKS_LOGIC, BLOCKS_SCRIPT,
  heading('the pages made from more than one section: the list of the issues, the systems and Claude\'s work (pageIssueTable.ts, pageSystems.ts, pageNow.ts)'),
  IT_SCRIPT, SYSTEMS_SCRIPT, NOW_SCRIPT,
  LISTS_LOGIC, CODE_LOGIC, EXPO_LOGIC, METERS_LOGIC,
  LISTS_SCRIPT, CODE_SCRIPT, EXPO_SCRIPT, METERS_SCRIPT,
  heading('the Uploads page: recordings and files from every organization and language (pageUploads.ts)'),
  UPLOADS_LOGIC, UPLOADS_SCRIPT,
  heading('new people and who stays, on the People and organizations page (pageGrowth.ts)'),
  GROWTH_LOGIC, GROWTH_SCRIPT,
  heading('what a chart says under the pointer: a line and its values (pageHover.ts)'),
  HOVER_LOGIC, HOVER_SCRIPT,
  heading('the button that makes the menu small and whole again (pageShell.ts)'),
  MENU_SCRIPT,
  heading('what a box shows while it loads, and when its answer fails (pageLoading.ts)'),
  LOADING_SCRIPT,
  heading('the line of merges at the top of the Releases page (pageReleaseLine.ts, pageReleaseLineDraw.ts)'),
  RLINE_LOGIC, RLINE_SCRIPT, RLERR_SCRIPT
];
