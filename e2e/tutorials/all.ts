// Every tutorial video, by id, in the order the plan lists them by who
// watches (the plan: "Tutorial videos: what to make and how to keep them current").
import type { Who } from './playlists';
import type { Step, Tutorial } from './tutorial';
import { addALanguage } from './add-a-language';
import { backTranslateAPassage } from './back-translate-a-passage';
import { chooseTheAppLanguage } from './choose-the-app-language';
import { consultantCheck } from './consultant-check';
import { createAnAccount } from './create-an-account';
import { answerFeedback } from './answer-feedback';
import { doACheck } from './do-a-check';
import { editAFinishedVersion } from './edit-a-finished-version';
import { findYourWayAround } from './find-your-way-around';
import { howLangQuestWorks } from './how-langquest-works';
import { thePathOfAPassage } from './the-path-of-a-passage';
import { createYourAccountAndLookAround } from './create-your-account-and-look-around';
import { finishAndAskForACheck } from './finish-and-ask-for-a-check';
import { giveEachPartItsVerse } from './give-each-part-its-verse';
import { hearMoveDeleteParts } from './hear-move-delete-parts';
import { inviteYourTeam } from './invite-your-team';
import { letPeopleIn } from './let-people-in';
import { changeARole } from './change-a-role';
import { makeARole } from './make-a-role';
import { getALanguageReady } from './get-a-language-ready';
import { showALanguageToThePublic } from './show-a-language-to-the-public';
import { groupLanguagesIntoACluster } from './group-languages-into-a-cluster';
import { getTheBlueCheck } from './get-the-blue-check';
import { shareTemplatesAndFlows } from './share-templates-and-flows';
import { removeFromTheRecord } from './remove-from-the-record';
import { joinYourTeam } from './join-your-team';
import { keyWords } from './key-words';
import { readBiblesBesideAPassage } from './read-bibles-beside-a-passage';
import { recordAPassage } from './record-a-passage';
import { setUpTheReviewChecks } from './set-up-the-review-checks';
import { askSomeone } from './ask-someone';
import { moveAPassageAlong } from './move-a-passage-along';
import { chooseReferenceMaterial } from './choose-reference-material';
import { writeAStudyGuide } from './write-a-study-guide';
import { chooseAContentTemplate } from './choose-a-content-template';
import { divideBooksIntoPassages } from './divide-books-into-passages';
import { followALanguage } from './follow-a-language';
import { somethingElse } from './something-else';
import { startAnOrganization } from './start-an-organization';
import { studyAPassage } from './study-a-passage';
import { takeBackAReview } from './take-back-a-review';
import { useTheHelp } from './use-the-help';
import { versionsAndHistory } from './versions-and-history';
import { workWithoutInternet } from './work-without-internet';
import { yourAccount } from './your-account';
import { reportOrBlockSomeone } from './report-or-block-someone';
import { lookAroundWithoutAnAccount } from './look-around-without-an-account';
import { followProgressAsAViewer } from './follow-progress-as-a-viewer';
import { reportsOnTheWeb } from './reports-on-the-web';
import { bringInYourOwnMaterial } from './bring-in-your-own-material';
import { readAnyOrganization } from './read-any-organization';
import { uploadATeammatesBackup } from './upload-a-teammates-backup';
import { keepYourWorkSafe } from './keep-your-work-safe';
import { getYourWorkBack } from './get-your-work-back';
import { shareWorkNearby } from './share-work-nearby';
import { letSomeoneInWithoutInternet } from './let-someone-in-without-internet';
import { RELEASED, type WaitedFor } from './released';

/** The scripts whose features people do not all have yet (released.ts): made only by hand, never each night or on YouTube. */
export const WAITING: Tutorial[] = [];
function when(feature: WaitedFor, ...videos: Tutorial[]): Tutorial[] {
  if (RELEASED[feature]) return videos;
  WAITING.push(...videos);
  return [];
}

/** For days with no internet, two videos show what more a person can do: named once people have both features. */
const FOR_LONGER: Step = {
  screen: 'workspace',
  say: "Without internet for many days? The videos 'Share work with teammates without internet' and 'Keep your work safe with a backup' show what else you can do. They are linked in the description below.",
  videos: ['share-work-nearby', 'keep-your-work-safe'],
  stay: 1.5
};
// Added here and not in its script: a change to a script's file films the video again in every language (nightly.ts).
const withoutInternet: Tutorial = RELEASED.nearby && RELEASED.backup ? { ...workWithoutInternet, steps: [...workWithoutInternet.steps, FOR_LONGER] } : workWithoutInternet;

/** Who each video is for, which is its playlist on YouTube (playlists.ts), each in the plan's order. */
export const GROUPS: { who: Who; videos: Tutorial[] }[] = [
  {
    who: 'everyone',
    videos: [howLangQuestWorks, thePathOfAPassage, createYourAccountAndLookAround, joinYourTeam, createAnAccount, findYourWayAround, useTheHelp, withoutInternet,
      ...when('nearby', shareWorkNearby), ...when('backup', keepYourWorkSafe, getYourWorkBack), chooseTheAppLanguage, yourAccount, reportOrBlockSomeone]
  },
  {
    who: 'admins',
    videos: [startAnOrganization, addALanguage, getALanguageReady, inviteYourTeam, letPeopleIn, changeARole, makeARole, showALanguageToThePublic, groupLanguagesIntoACluster,
      getTheBlueCheck, shareTemplatesAndFlows, removeFromTheRecord, ...when('nearby_join', letSomeoneInWithoutInternet), ...when('backup', uploadATeammatesBackup)]
  },
  { who: 'leads', videos: [setUpTheReviewChecks, askSomeone, moveAPassageAlong, chooseReferenceMaterial, chooseAContentTemplate, divideBooksIntoPassages, followALanguage, writeAStudyGuide] },
  {
    who: 'translators',
    videos: [studyAPassage, recordAPassage, hearMoveDeleteParts, giveEachPartItsVerse, finishAndAskForACheck, answerFeedback, keyWords, readBiblesBesideAPassage, versionsAndHistory, editAFinishedVersion,
      somethingElse]
  },
  { who: 'reviewers', videos: [doACheck, backTranslateAPassage, consultantCheck, takeBackAReview] },
  { who: 'followers', videos: [lookAroundWithoutAnAccount, followProgressAsAViewer, reportsOnTheWeb, bringInYourOwnMaterial, readAnyOrganization] }
];

export const TUTORIALS: Record<string, Tutorial> = Object.fromEntries(GROUPS.flatMap((g) => g.videos).map((t) => [t.id, t]));

/** Every script, the waiting ones among them: what is walked, checked, or filmed by its name. */
export const SCRIPTS: Record<string, Tutorial> = { ...TUTORIALS, ...Object.fromEntries(WAITING.map((t) => [t.id, t])) };
