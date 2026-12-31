-- The words Claude may read in what a person wrote
-- (docs/decisions/2026-12-31-claude-gets-no-personal-data.md): the list that masked.words_out
-- (20261231051600_words_people_write.sql) lets through. Made by `node scripts/known-words.mjs --sql`
-- from the app's own texts and scripts/known-words-lists.mjs: no outside data, and no person's text.
--
-- masked.known_words: a word, the languages of the app it is known in, and those in which it names a button
-- or a screen. masked.word_lists: names that are also words, words before a name, words that are ours, the
-- books of the Bible and the like. No login reads either. It only adds rows, and running it again changes nothing.

create schema if not exists masked;
create table if not exists masked.known_words (
  word text primary key,
  langs text[] not null default '{}',
  labels text[] not null default '{}'
);
create table if not exists masked.word_lists (
  kind text not null check (kind in ('name', 'capital', 'title', 'cue', 'term', 'book', 'counted', 'digit', 'joined')),
  word text not null,
  primary key (word, kind)
);
create index if not exists word_lists_kind on masked.word_lists (kind);

insert into masked.known_words as k (word, langs)
  select distinct w, array['en'] from regexp_split_to_table(btrim($w$
a aal abandoned abbr abbreviation abc abilities ability able about above absent abused accents accept acceptable acceptance accepted accepting accepts access
access-token accessibility accessible accident account account's accounts accuracy accurate acknowledgement across act acted acting action action's activate
active activity actor actor's actors acts actual actually adapt adaptation adapted adapter adapters adapting adapts add add-wins added adding addition additional
additions additive address address's addressed addresses adds adjustable adjustment adjustments admin admin's administrator admins admit admitted adopt adopted
adopting adoption adopts ads advanced advances advert advertise advertises advertising adverts advice advises advisory affected affordance afresh after
afterwards again against age agent agent's agentic agents ages aggregates ago agree agreed agreeing agreement agrees ahead aimed aims air airplane alarm alert
alert's alerts algorithms alias aliases aligner aligners alignment alike alive all allow allowance allowed allowing allowlist allows almost alone along alongside
aloud alphabet already alright also alter alternative although always am amend amended amendment amendment's amendments amends among amount an analysis analytics
anchor anchors and anglais animals animated animation annotation annotations announce announced annoying anon anonymous another another's answer answer's
answered answering answers any anymore anyone anyone's anything anytime anyway anyways anywhere apart app app's app-only appear appearance appeared appears
append append-only appended appending appends application applied applies apply applying approach appropriate approval approve approved approver approves
approving approximate apps arbitrary architectural architecture archive archived archives are area areas aren't argue argument arguments arithmetic around
arranged array arrival arrivals arrive arrived arrives arriving arrow arrows article article's articles artifact artifacts as ascending aside ask asked asker
asker's asking asks asleep asserting assess assessed assessment asset asset's assets assign assigned assignee assignment assignments assigns assistant
assistant's assume assumed assumes asymmetric async at atomic attach attached attaches attack attacking attacks attempt attempt's attempts attention attest
attestation attestations attested attributes audience audio audio's audit audit's audits authenticated authenticates authentication authenticator authenticator's
authenticators author author's authorities authority authorization authorize authorized authorizes authors auto-merge autolinking automated automatic
automatically automating automation availability available avatar average avoid avoids await awaited awake away awdl axe back back-off back-translate
back-translated back-translates back-translation back-translator backdated backdrop backend background backlog backoff backs backup backup's backups backwards
bad badge badges band bands bandwidth banner bar bar's bare barley barrel bars base based baseline baselines batch batch's batched batches batteries battery be
beacons bearer beat beats became because become becomes been before before's began begin beginning begins begun behalf behave behaved behaves behavior behaviour
behind being believed bell bell's belong belonged belongs below below-gate belt bench benchmark benchmarks beside besides best better between beyond big
big-languages bigger biggest bigint bilingual bill billed billing billion bills bin binary bind binding binding's binds bit bite bitrate bits black blank blanks
blob blobs block blocked blocker blockers blocking blocks blue blueprint board bodies body bold book book's bookmark books boolean bootstrap border bot both
bottleneck bottom bought bounce bound boundaries boundary bounded bounds box box's boxed boxes boy bpmn branch branch's branches brand breadcrumb breadcrumbs
break breakdown breaking breaks breath bridge brief briefly bright bring bringing brings broadcast broadcasting broadcasts broader broke broken brother brothers
brought browse browser browser's browsers browses browsing bubble bubblewrap bucket bucket's buckets budget budgets buffering bug bugs build build's building
builds built built-in bulk bullying bump bump-default bump-large bump-slow bumps bundle bundled bundles burden burning burst bursts busiest business busy but
button button's buttons by bye bypass byte bytes cable cache cached caches caching cadence cafe calculator calendar call call's callback called caller caller's
callers calling callout calls came camera can can't canary cancelled cancels candidate candidates cannot canon canonical cant canvas cap capability capacity
capital capitals capped capped-heap caps caption caption-free captions captive capture captured captures card card's cards care careful carried carrier carrier's
carriers carries carry carrying cascade case cases catalog catalogs catch catch-all catch-up catches category caught cause caused causes ceiling cell cent
central centred cents certain certificate certificate's certificates certified chain chain's chains chance change change's changed changes changing channel
channel's channels chapter chapter's chapters character characteristic characters charge charged charger charging charis chart chart's charts chase chat cheap
cheaper cheapest check check's checkbox checked checker checkers checking checklist checkmark checkout checkout's checkpoint checkpoint's checkpoints checks
chevron child children chip chips choice choices choose chooser chooses choosing chose chosen chunk chunk's chunks church ciphertext circle cite cited cites
claim claimed claimer claiming claims class classes classification clean clean-up cleaned cleanly cleanup clear cleared clearer clearing clearly clears click
clickable clicked clicking client client's clients clip clips clock clocks clone cloned clones close closed closes closest closing closures cloud cloud's cluster
cluster's clusters cluttered coarse code code's code-like codemod codes coding cold collapsed collapses collapsible collect collected collecting collection
collection's collections collects collide color colors colour coloured colours column column's columns combine combined come comes coming command commands
comment comment's commentary commented comments commercial commit commit's commits committed common community commutative compact compacted compare compared
compares comparing comparison comparisons compassion compatibility compete compile compiled compiles complete completed completely completeness completes
completion complex compliance component components composed composes comprehensive compressed compression compute computed computer computer's computes concept
concepts concern concerns concurrency concurrent condition conditional conditions config configs configurable configuration configured confirm confirmation
confirmations confirmed confirming confirms conflict conflicts confuse confused confusing connect connectable connected connecting connection connection's
connections connector connects consent consideration considered consistent constant constraints construction constructor consultant consultant-approved
consultants consumer contact contain container container's containers contains content content-addressed content-free contents context continuation continue
continued continues contract contracts contradicts contributor control controlled controller controls conventions convergence conversation conversations convert
converted converters converting converts cookie coordinates coordinator coordinator's coordinators copied copies copy copy's copy-claude copy-conflict copying
copyright core core's cores corner corners correct corrected correcting correction corrections correctly correctness corrects cost costing costly costs could
couldn't couldnt count counted counter counterpart counters counting countries country country's counts couple courier cover coverage covered covering covers
crash crashed crashes crashing create created creates creating creation creator creator's credential credentials credit credited crediting credits criteria
critical cron cross crossed crosses crowd crumb crumbs crypto culture curl current currently cursor custom customer cut cut's cut-off cutoff cutover cuts cutting
cycle d daily damaged danger dark darker darkest dash dashboard dashboard's dashboards dashed dashes data database database's databases date date-named dated
dates day day's day-met days dead dead-end deadline deadlines deadlocks deals dealt dear debug decide decided decides deciding decision decision's decisions
declaration declarations declare declared declares decline declined declining decoded decodes decrypt decrypted deep deeper default defaults deferred deferring
define defined defines delay delayed delays deletable delete delete-account deleted deletes deleting deletion deletions deliberate deliver delivered deliveries
delivering delivers delivery delivery's demand demo demo's denied deny departs departure departures depend dependencies dependency depending depends deploy
deploy's deployed deployment deploys deps depth derivation derivations derive derived derives descending describe described describes description descriptions
design designed desktop despite destination detail detailed details detect detection detector determine determined deterministic dev dev's developer developer's
developers development device device's device-only devices devops devs diag diagnostic diagnostics diagram dialect dialects dialog dialogs dials dictionaries
dictionary dictionary's did didn't didnt died dies diff differ differed difference differences different differently differs difficult digest digests digit
digits dim dimmed dimming dims direction directions directly directory disability disable disabled disables disagree disagreed disappear disappeared disappears
disc disconnect disconnected disconnects discovery discuss discussion discussions disguise disguise's disguised disk dispatcher display distinct distribution
district divide divided divider divider's divides dividing divisions do doc dock docs document document's documentation documented documents docx does doesn't
doesnt doing dollars domain domains don't done dont door door's doors dot dotenvx dots dotted double doubled doubles doubling doubt down download download's
downloaded downloader downloading downloads dozen draft draft's drafted drafting drafts drag dragged dragging drain drained draining drains draw drawer drawing
drawings drawn draws drew drift drive driver drivers drives driving drop dropped dropping drops dry due duplicate duplicated duplicates duration durations during
dynamic e e-mail each ear earlier earliest early eas-cli easier easily easy eat echo echoed echoes echoing edge edges edit editable edited editing edition
editions editor editor's editors edits effect effects efficiency effort egress eight either eject elder elders element element's eleven eligibility eligible else
else's elsewhere email email's emailed emails embedded emission emit emits emitted emptied empties empty emulator emulator's emulators enable enabled enables
encoder encodes encoding encourages encrypted encryption end end-to-end ended ending endorsement endpoint endpoints ends energy enforced enforcement enforces eng
engine engines enough enter entered enters entire entity entries entry entry's entrypoint enumerated env envelope envelope's environment environment's
environments episode equal equals equipment equivalent erases erasing error error's errors establish estimate estimates etc ethnicity evangelical even evening
event event's events ever every everyone everyone's everything everywhere evicted eviction evidence exact exactly example examples exceeded excellent except
exception exchange exchange's exchanged exchanges exclude excluded excludes exclusion executable executor exercise exist existed existing exists exit exits
expanded expands expect expected expects experience experiment experimental expire expired expires expiry explain explained explaining explains explanation
explanatory explicit explicitly explore explorer expo-audio expo-audio's expo-network expo-sqlite's expo-updates export export's exported exports exposed exposes
exposure expression extend extended extends extension extensions external extra eye face faces facets fact factor factory factory-fresh facts fail failed failing
fails failure failure's failures faint faintly fake fakes fall fallback fallbacks falling falls false families family family's fan far far-ahead farm fast
fast-check faster fatal father fault fault's faults feast feature feature's features fed feed feed's feedback feeds feel fell fetch fetched fetches fetching few
fewer fewest ffmpeg fia-align field field's fields fifteen fifth figure figures file file's filed files fileset filesets filing fill fill's filled filling fills
film film's filmed filming filming's films filter filtered filtering filters final finalization finally find finder finding findings finds fine finer finger
finger's fingerprint fingers finish finished finishes finishing fire fired fires firewall first first-download first-time first-visit fit fitness fits five
five-hour five-minute fix fix's fixed fixer fixes fixing fixture fixture's fixtures flag flagged flags flake flaky flash flat fleet fleet's flight flip flips
flood floor flow flow's flows focus focused foes fold fold's folded folder folder's folders folding folds follow follow-up follow-ups followed follower followers
following follows font foot footer footer's footnote footnotes for forbid forbids force forced forces foreground foreign foresaw forever forge forged forgery
forget forgets forgetting forgot forgotten fork form format formats formatted formed forms forth fortnight forty forward forwarded found foundation four fourteen
fourth fraction frame frame's framed frames framework free freed freeing frees freeze freezes freezing fresh friend friends from front froze frozen full
full-screen full-speed fuller fully function function's functionality functions funny further future g gain gained gains game gap gaps garbage gate gate's gated
gates gateway gateway's gathering gathers gave gender general generally generate generated generates generation generations gesture gestures get gets getting
ghost gigabytes girl git give given giver gives giving glance glass glitch global globe gloss glossary glottocode glottocodes go go-ahead goal goes going golden
gone good goodbye got grandparents grant grant's granted granting grantor grants gray great green greeting greetings greets grep grew grey greyed grid grip
ground group group's grouped grouping groups grow grow-only growing grown grows growth guarantee guard guarded guardrails guards guess guessed guesses guest
guests guidance guide guide's guidelines guides gzipped h had half halfway halves hand hand-off hand-on hand-over hand-over's hand-overs hand-written handed
handful handing handle handled handler handlers handles handling hands hang hangs happen happened happening happens happy hard harder hardware harm harmful
harmless harness has hash hashed hashes hashing hasn't have haven't having hdy he head head's headed header header's headers heading headings headline heads
headset headset's health healthy heap hear heard hearing hears heartbeat heavy height held hello help help's help-mode helped helper helper's helpers helpful
helping helps her here hers herself hex hey hi hid hidden hide hides hiding high higher highest highlight highlighted highlights him himself hint his history hit
hits hold hold-to-record holder holder's holding holdings holds hole holes hollow home homes honest honours hook hooks hop hope host host's hosted hostile
hosting hosts hot hotspot hotspot's hour hour's hourly hours house hover how how-to however hundred hundreds hung hurt hybrid i i'd i'll i'm i've icon icon's
icons id idea ideas idempotence idempotent identical identified identifier identifiers identifies identify identity idle ids if ignore ignored ignores ignoring
illegal illustrated illustration illustrations im image image's images immediately immutable impact implement implementation implemented implements implicit
import import's importance important imported importer importer's importers importing imports impossible improve improvements in in's in-app in-memory
inaccessible inactive inappropriate inbox incident include included includes including incognito incoming incomplete incorrectly incremental independent
independently index indexes indicator indicators individual inferred info informally information infrastructure ingest inherit inherits initiator injected inline
input inputs insert inserted inserts inside inspect inspection install install's installed installer installing installs instance instances instantiates
instantiation instead instruction instructions int intact intake integer integrated integration integrity intended intent interaction interactions interactive
interface interim internal internet interrupted interruption interval intimidation into intro introduction introductions introductory intros invalid invalidates
invariant invariants inventory inverse invitation invitations invite invite's invite-email invited inviter inviter's invites inviting invoices involved involving
ios is isn't isnt isolate isolate's isolation issue issue's issued issuer issues it it's item item's items its itself ive jar job job's jobs join join's
join-request joined joiner joiner's joiners joining joins journal journey journeys jsonb judge judged judges judgment jump jumps just keep keep-alive keep-awake
keeping keeps kept kept-on-disk key key's key-term key-value key-word keyboard keyboard's keyed keys keystroke keywords kill killed kilobytes kind kind's kinds
kit kit's knew know knowing knowledge known knows label labelled labelling labels lack lacked lacking lacks ladder lag lagging laid land landed landing lands
landscape lane lanes langquest-next language language's language-level language-scope language-stream languages languoid languoid's languoids lapse lapses laptop
laptop's large larger largest last last-writer-wins lasted lasting lasts latch late latecomer lately latency later later-dated latest launch launcher launches
layer layers layout lays lazily lazy lead lead's leader leaders leads leaf leak leaked leaks learn learned learns least leave leaves leaving led ledger ledger's
left leftover legacy legal legend leisure length lengths less lesson lessons let let's let-go let-in lets letter letters letting level levels lever lexicon
lexicon's lexicons libraries library library's licence licence's licences license licensed licenses lie lies life lift lifted lifting lifts light lighter lights
like liked likeliest likely likewise limit limit's limited limiter limits line line's lined lines link link's linked linking links lint lints list list's listed
listen listened listener listener's listeners listening listens listing listings lists lit literal little live lived lives load loaded loading loads local
local-only localization localized locally location lock lock's locked lockfile locks log log's logged logic login logins logs long long-offline longer longest
look look's look-alike look-ups looked looked-after looking looks lookup lookups loop loopback loops looser lose loses losing loss lost lot lots loud loudness
love low low-end low-resource lower lowercase lowered lowers lowest lucide luk lure m machine machine's machine-translated machinery machines macroareas
macrolanguage made made-up mail mailbox mailbox's main main's maintained major make maker maker's makers makes making malformed man manage management manager
manager's managers manages manifest manifest's manifests manual many map mapped mapping mappings maps mark markdown marked marker market marking marks mask
masked match matched matcher matches matching material material's materializer materials matrices matrix matter matters max maximum may maybe me mean meaning
meanings means meant meanwhile measure measured measurement measurements measures mechanism media median medium meet meeting meeting's meetings meets meetup
megabyte megabytes member member's members membership membership-default memberships memoized memory memory's men mend mended mends mention mentions menu menu's
menus merely merge merge's merged merges merging message message's messages messaging messy met meta metadata meter method method's mic microphone mid-file
mid-run mid-session middle midnight might migration migration's migrations milestone milestones million millisecond milliseconds min mind mine minimum mint
minute minute's minutes mirror mirrors misleads mismatch miss missed misses missing mistake mistaken mistakes mistyped misused mix mixed mixes mixing mobile mock
mocks mockups modal mode mode's model model's modelled models moderation moderator moderator's moderators modes module module's modules moment moments money
monitor mono month month's monthly months more morning most mostly mother motion mount mounted mouse mouth move moved moves moving ms much multi-select multipart
multiple multiplied music must must-pass mutant mutants mutation muted my myself name name's named names namespaced naming narrow narrowed narrower narrows
nation nationality native natively natural nav navigable navigate navigation near nearby nearby's nearby-link nearer nearest nearly necessary need needed needing
needs needs-changes neighbours neither network network's neutral never new newcomer newcomer's newcomers newer newest news next ng-langquest-ux nice night
night's nightly nightly's nights nine no no-derivatives no-org no-signal noble's nobody nobody's nodes noise noisy non-commercial non-members nonce nonces none
nor normal normally not not-before not-listed note note's noted notepad notes nothing notice noticeable noticeably noticed notices noticing notification
notifications noun now nowhere npm npx nudge nudges nudity null number number's numbered numbering numberings numbers nyibol-deng object object's objects
observations obvious odd of off offensive offer offered offering offers official offline offline's offset often ok okay old older oldest omt on on-device
onboarding once one one's one-hop one-line one-link one-minute one-next-action one-person one-time one-update-bar-at-a-time one-way ones online only onto open
open-for-review opened opening opening's openings opens operating operation operational operations operator ops opt opt-in option optional optionally options or
oral orange order order's order-independence order-independent ordered ordering orders ordinary org's org-feature org-scope organization organization's
organization-level organization-scope organization-wide organizations organize organized orgs orientation orients origin original original's originals other
other's others otherwise our ours out outbound outbox outcome outcomes outdoors outgrow outgrows outlasts outline outline's outlined outlines outlive outlives
output outright outside outsiders oven over over-the-air overall overflow overlap overlaps overlay override overrides oversized overviews overwrite overwrites
owed owes own own-email own-file owner owner's owners owning owns pace pack package package's packages packed packet packing packs padding page page's paged
pages paging paid painting pair pair's pairing pairings pairs pale palest pane panel panes paper paragraph paragraphs parallel param parameter parameters params
parent parents parity parse parsed parses parsing part part's part-filled part-way partial partially participant participants particular partition partition's
partitions partly partner partner's partners parts partway party pass pass's passage passage's passages passed passes passing passphrase password password's
passwords past paste pasted pastor patch patched patches patching path path's paths pattern patterns pause paused pauses pausing pay paying payload payloads pays
peak peaks peer pencil pending people people's peoples per per-event per-field per-lane per-language per-organization per-unit per-user percent percentage
percentile perfect performance perhaps pericope pericopes period permanent permission permissions permutation persisted persistence persistent persists person
person's persona personal personas phase phases phone phone's phone-check phone-only phone-wide phones photo photos phrase physical pick picked picker picker's
pickers picking picks picture picture's pictured pictures piece piece's pieces pile pill pills pin pinch ping pings pink pinned pins pipe pipeline pipeline's
pipes pixels place placed placeholder placeholders placement placements places plain plainly plaintext plan plan's planned planning plans plants platform
platform's platforms play playable playback played played-back player player's players playing playlist playlists plays please pls plug plugged plugin plugins
plural plurals plus plz pod pods podspec point pointed pointer pointing points poke pokes policies policy policy's polish polished poll polled polling polls pool
pooler pooler's poor poorly pops por port portal ported portrait ports position possible post post-processor posted posting posts pour power practice
prayer-robin pre-launch pre-merge pre-push precedence precise preconditions prefer preferred prefers prefix prefixes prepaid preparation prepare prepared present
preserve preserves preset press pressed presses pressing pressure prevent prevents preview previews previous price pricing primary principle principles print
printed prints prior prioritize prioritized priority privacy private privilege privileges probably probe problem problem's problems process processed processes
processing processor produce produced producer produces product production production's products profile profiles program programmer programs progress project
project's project-level projected projection projections projects promised promises promote prompt prompts proof proofs propagation properly properties property
property-tested proportion proposal proposals propose proposed proposes prose protect protected protecting protection protects protocol prototype prove proved
proven proves provider providers proving provisioning proxy prune pruned prunes pruning psalm pseudonymous psql pts public publication publicly publish
publishable published publisher publisher's publishers publishes publishing pull pull's pulled pulling pulls pulses pulsing punctuation pure purge purged purple
purpose purposes push pushed pushes pushing put puts putting quadratic quality quantum quarantine quarter queries query quest question question's questions
quests queue queue's queued queues quick quicker quickly quiet quieter quietest quietly quit quite quits quiz quorum quota quote quoted quotes race radio radios
rail raise raised raises raising ran random randomness range ranges ranked ranking ranks rare rarely rarer ratchet rate rate-limited rates rather rating raw
re-exports re-queued re-queues re-renders re-run re-runs re-send re-sorts re-stamps reach reachability reachable reached reaches reaching react-freeze
react-native-screens react-native-web read read-only readable reader reader's readers reading readings reads ready ready's ready-made real real-phone really
realtime reason reasoning reasons rebase rebuild rebuilds rebuilt rec receipt receipts receive received receiver receives receiving recent recently recheck
recipient reclaim recognisable recommend recommendation recommendations recommended recommending recommends recomputes reconciler reconciliation reconnect
reconnecting record record's recorded recorder recorder's recorders recording recording's recordings records recounts recover recovered recovers recovery recurs
red redacted redaction redactions redeemed redeemer redeems redemption rederive redesign redirect redirects redo redone redraw redraws redrew reduce reduced
reducer reducer's reducers ref refer reference referenced references refilming refold refold-default refold-large refolded refolding refolds refresh refreshed
refreshes refreshing refs refusal refusals refuse refused refuses refusing regards region regions register registered registers registration registry regression
regular reinstall reinstalled rejected rejection rejections rejects related relation relations relaunch relay relay's relayed release release's release-branches
released releases relevant reliable reliably relies religion reload reloaded reloads rely remain remaining remains remedy remember remembered remembering
remembers reminder reminders reminds remote remount remounts removal remove removed removes removing rename renamed renames renaming render rendered renderer
rendering renderings renders renew renewal renewed renewing renews renumbered reopen reopened reopening reopens reordered repair repaired repairs repeat repeated
repeats replace replaced replacement replaces replacing replay replayed replies reply repo repo's report report's reported reporter reporting reports
repositories repository repository's reproduce reproduced reproduces reproduction request request's requested requests require required requirement requirements
requires requiring rerun reruns research research's researcher resend reserved reset resets resident resolve resolved resolves resort resource resources respond
responder responder's response responses responsible rest restamp restamped restart restarted restarting restarts restated restates resting restore restored
restores restoring restricted restructure rests resubmits result results resumable resume resumed resumes retain retained retains retelling retells retention
retire retired retires retiring retried retries retry return returned returning returns reuse reused reuses reveals reversal reverse reverse-if reversed
reversible revert reverted reverts review review's review-link reviewed reviewer reviewer's reviewers reviewing reviews revise revised revision revisions
revocation revoke revoked revokes revoking rewrite rewrites rewriting rewritten rewrote ride right right-to-left rightly rights ring ringed rings rise rises
rising risk risks river roadmap robot robot's robots rogue role role's role-based role-by-passage roles roll rollback rolled rolled-back rollout rolls room
room's rooms root rotate rotated rotates rotating rotation roughly round round-trip round-trips rounds route route's routes routine routine's routines routing
row row's row-level rows ruach rule rule's ruled rules ruleset run run's runaway rung runner runner's runners running runs runtime runtime's s sad safe safest
safety said sale salt salted salts same sample sampled samples sandbox sat satisfy save save's saved saves saving saw say saying says scale scales scan scan-only
scanned scanner scanning scans scenario scenarios scene scenes schedule scheduled scheduler scheduler's schedules schema schemas scheme school scope scoped
scopes score scored scores scout scouts scratch screen screen's screens screenshot screenshots script script's scripts scroll scrolled scrolling scrolls scrypt
scrypt's seal sealed sealing seals seam search searchable searched searches searching second secondary seconds secret secrets section section's sections securely
security see seed seeded seeds seeing seek seem seemed seems seen sees segment segments seldom select selected selecting selection selector selectors selects
self-contained self-harm sell semantics send sender sender's sending sends sense sensitivity sent sentence sentences separate separately separation seq sequence
serial serialized serializes serious serve served server server's server-calls server-only server-side server-written servers serves service service's
service-role services serving session session's sessions set set's set-aside set-up sets setting settings settle settled settles settling setup seven several
severity sex sexual shade shaded shadow shall shallow shape shaped shapes shard shards share share's share-alike shared shared-key-words sharer shares sharing
she shed shedding sheds sheet sheet's sheets shelf shell shelved shepherd shim ship shipped shipping ships short shorten shortened shorter shortest shot should
shouldn't show showed showing shown shows shrink shrinks shut sibling side side-by-side sidebar sides sideways sight sign sign-in sign-ins sign-out sign-up
signal signals signature signatures signed signed-in signed-out signer signer's signers signing signs silence silent silently similar simple simpler simply
simulated simulation simulator simulator's simulators sin since single single-action single-org sister sisters sit site site's sites sits six six-stage sixteen
sixth sixty size sized sizes skeleton skew skill skill's skills skip skipped skipping skips slack slash sleep sleeps slices slide slider slides slideshow sliding
slightly slip slop slot slots slotted slow slow-default slow-large slowdown slower slowest slowly slowness slows small smaller smallest smoke smokes snap snaps
snapshot snapshot's snapshots sniffer so socket soft sold solid solution solved some somebody someone someone's something sometimes somewhere son song songs soon
sooner sorry sort sorted sorts sound sounds source source's sources sourcing space spaces spam spans spare spares speak speaker speakers speaking speaks spec
spec's spec-validated special specific specification specs speech speed speeds spell spelling spend spends spent spin spinner spinning spins spirit split splits
splitter splitting spoke spoken spot spotlight spread spreadsheet spreadsheets square squares stable stack stack's stacked stacks staff staff's stage stage's
staged stages staging stale stall stalled stalls stamp stamped stamps stand stand-in standard standing stands star start started starters starting starts startup
state state's stated statement statements states static status statuses stay stayed staying stays steady steer step step's steps steward stewards stick stick's
sticks sticky still stills stock stolen stood stop stopped stopping stops storage store store's stored stores stories story straight strand stranded strands
strange stranger stranger's strangers strategist strategist's strategy stream stream's streamed streaming streams strengthen stretch stretched stretches
stretching strict stricter string stringified stringifies stringify strings strip strips strong struck structure structured stub stubbed stubs stuck student
students studies study study's studying style styles styling sub sub-line subject subjects submission submissions submit submits submitted subnet subpath
subscribable subscribe subscribed subscribes subscription subscriptions subset subtitle subtle succeeds success successful successfully such suddenly sudo
suggest suggested suggesting suggestion suggestion's suggestions suggests suit suitable suite suite's suites sum summaries summary summed sums sun supabase-js
supabase-js's superseded supersedes supplied supplies supply support supported supports supposed sure surface survey survive survived survives survivors
suspended suspending swap swapped swaps sweep swipe swiped switch switch's switched switcher switches switching sync sync's synced synchronous syncing syncs
synthetic system system's tab tab's table table's tables tablet tablets tabs tag tagged tagging tags tail take take's take-backs taken takeover taker takes
taking talk talked talking talks tall taller tallest tallied tallies tally tally's tampered tap tappable tapped tapping taps target targets task tasks teach
teacher teachers teaches teaching team team's teammate teammate's teammates teams technical telemetry tell telling tells temp template template's templates
temporary ten ten-minute tens tense tenth term term's terminal terms terrible terrorism test test's tested tester testers testing tests text text's texts than
thank thanks that that's thats the their theirs them theme themselves then there there's therefore these they they're thin thing things think thinking third
third-party thirteen this those though thought thoughts thousand thousands thread thread's threads threats three threshold thresholds threw through throughout
throughput throw throwing thrown throws thumb tick ticked ticking ticks tie tied tier tiers ties tile tile's tiles till time time-out timed timeline timeline's
timelines timeout timeouts timer timers times timestamps timing timings tinted tiny tired title title's titled titles to to-do toast toast's toasts today today's
together toggle toggles token token's tokens told tolerates tombstone tomorrow tone tones tonight tonight's too too-old took tool toolbar tooling tools tooltip
top top-level top-up topic topic's topics total totals touch touched touches touching tour tours toward town trace traces track tracked tracker tracking tracks
trade-off traffic trailer transaction transactions transcript transcription transcripts transfer transferred transfers transient transit transition translate
translated translates translating translation translation's translations translator translator's translators transport trap traps trash travel traveling travels
tray treat treated treats tree tree-shake trial triangle tried tries trigger triggers trigram trim trip trips trouble true truly trunk trust trusted trusting
trusts truth try try's trying tunable tune tuned tunnel turn turned turning turns tutorial tutorials twelve twenty twice twin twins two two-day two-link type
type's typecheck typed types typing ui-web unable unaffected unanswered unasked unassigned unattended unblock unblocks unbound unbounded unbroken unchanged
unclear uncommitted unconfirmed uncounted uncovered undeclared under underlined underneath understand understands understood undid undo undoes undone unfilled
unfiltered unfinished unflagged unfortunately ungroup ungrouped ungroups unique uniqueness unit unit's units universal unknown unless unlike unlink unlinked
unlisted unlock unmarked unmatched unmemoized unmerged unnoticed unnumbered unprotected unproven unreachable unread unreadable unrecorded unrelated unreliable
unresolved unrevoked unsafe unscheduled unsent unsigned unstarted unsynced untaken untested untick unticked until until-when untitled untouched untrue untrusted
unused unverified up up's update update's updated updates updating upgrade upgrades upload upload's uploaded uploader uploading uploads upon upper upright upsert
upward urgent us us-east usable usage use used useful user user's user-generated user-issue user-issues username users uses using usual usually v valid validate
validated validates validation validator validators value values vanished vanishes var variable variables variant variants varied vars vary vector vectors vendor
vendored verb verdict verdicts verification verified verifier verifies verify vers verse verse's verses versification versification-tool versifications version
version's version-diff versioned versions versus very via video video's videos view view's viewer's viewing views village village-audio village-default
village-large village-small violence virtual visibility visible visit visit's visits visual vitals vitest vivo vocabulary voice voices volume vote votes vouched
vowel wait waited waiting waits wake wakes waking walk walk-through walked walking walks walkthrough wall walls want wanted wants warn warned warning warnings
warns was wasn't wasnt watch watch's watchdog watched watches watching water wave waveform waves way way's ways we we'll we're we've weak weakens weakness wear
wears web web's webhook webhook's webhooks website website's websites week week's weekday weekend weekly weeks weigh weighed weighs weight weights welcome
welcomed well went were weren't what what's whatever whats wheel when whenever where wherever whether which whichever while while-open white who whoever whole
whole-document whole-language whole-log wholly whom whose why wide widen widened widening widens wider width wifi wildcard will win window window's windows wins
wire wired wires wiring wish with withdraw withdrawal withdrawing withdrawn withdraws withholds within without wizard woke woken woman women won't wont word
word's wording words work worked workerd workflow workflow's workflows working works workshop workspace workspace's worktree world world's worn worse worst worth
would wouldn't wrangler wrangler's wrap wrapped wrapping wraps write writer writer's writes writing written wrong wrongly wrote xlsx year years yellow yes
yesterday yet you you'll you're you've younger your yours yourself zero zhs zht zip zlib zone zoom zoomed zooms zzz zzzz
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['fr'] from regexp_split_to_table(btrim($w$
a a-t-elle a-t-il abouti abréviation absences absent absentes abîmé abîmée abîmés acceptable acceptation accepte accepter acceptez acceptez-la accepté acceptée
acceptées accessible accompagne accompagnent account accueil accueille accède accès accéder action active activer actives activez activité activé activée
activées activés actualisé actuelle actuellement adaptation adapte adapter adapté adaptée adaptées administrateur administrateurs adresse adressée affermir
affichage affiche afficher affichera affiché affichée affichées affichés affiner agent ai aide aident aider aidera aiderait aiderait-il aides aidé aie ailleurs
aime aimerais ainsi ait ajoute ajoutent ajouter ajouterons ajoutez ajoutez-en ajoutez-la ajoutez-le ajouté ajoutée ajoutées ajoutés aligne aligné alignée allait
aller allez allongé allumer allumé alors ambre ami amène an ancien ancienne anciennes anciens anges anglais anglaise anglaises annoter annulez-le annulé annulée
année ans aperçu apparaissent apparaît appareil appareils apparence apparentées appartiennent appartient appartient-il appel appelle appelé appli application
applications appliquer appliqué apporte apporter apprendre approbation approchez approuvez approuvé approuvée approximative appui appuie appuyer appuyé après
archivez-le archivé archivée ardent arrive arrivent arriver arrivera arrivé arrivée arrivés arrière arrête arrêtent arrêter arrêtez arrêtez-la arrêts arrêté
arrêtée arrêtés article articles as aspect assez atelier attaquer attaques atteint attend attendait attendant attendent attendez attendiez attendre attends
attente attention attribuer au au-dessus aucun aucune audio audios auditeur auditeurs aujourd'hui auparavant auprès auquel aura aurez auront aussi aussitôt
autant auteur auteurs automatique automatiquement automatiques autorisation autorisations autoriser autorisez autorisé autorités autour autre autrement autres
aux auxquelles auxquels avaient avait avance avancement avancer avancé avancés avant avec averti avertissement avez avez-vous aviez avis avoir avons ayant ayez
badge balaie-t-elle bande barre barres barré bas basse batterie beaucoup berger besoin bibliothèque biblique bibliques bien bientôt bienvenue bilingue blanc
blanche bleu bleue bloc bloc-notes blocage blocages bloque bloquer bloquez bloquez-la bloqué bloquée bloquées bloqués bon bonjour bonne bonnes bonsoir bord bords
bougé bout bouton boutons boîte brancher branchée bref brimades brouillon brouillons bruit bug bulle c'est c'était cache caché cadenas cadre cadres cahier calcul
calculatrice calculer calculée canal canon cantiques capture car caractères caractéristiques caroube carte cartes cas case casse cassé catholiques cause ce ceci
cela celle celle-ci celle-là celles celles-ci celui celui-ci cent cercle certaines certains ces cesse cessera cet cette ceux ceux-ci chacun chacune champ champs
change changement changements changent changeons changer changera changez changez-le changé chansons chants chapitre chapitres chaque charge chargement charger
chargeront charges chargeur chargez chargé chargée chargées charis chef chemin cherche cherche-t-elle chercher cherchez cherchez-y cherchons chez chiffre
chiffres choisi choisie choisies choisir choisirai choisirez choisis choisissant choisisse choisissent choisissez choisissez-en choisissez-le choisit choix chose
choses ci ci-dessous ci-dessus cinq circuit circuits citant citer clair claire claires classé clavier clique cliquer cliqué cloche clos close clé clés clôt coche
cocher cochez-le coché cochée cochées code codes coin collecte collecteurs coller collez collez-le collègue colonne colonnes colorer combien comme commence
commencent commencer commencez commencé commencée comment commentaire commentaires communautaire communautaires communauté comparer comparé comparée complet
complète comportement comprend comprendre comprends comprenne comprennent compris compte comptent comptes compté comptée comptées concerne concerné concernées
concernés condition conditions confiance confidentialité configuration configure configurent configurer configurez configuré configurée configurées confirmation
confirmer confirmé confirmée confondues connais connaissez connaissons connaît connectant connecte connectent connecter connecterez connectez connectez-le
connectez-vous connecté connectée connexion connue conserver conservé considérée consignes construire construisez consultant consultants consultation consultent
consulter consultez contacter contenir contenu contexte contiennent contient continue continuent continuer continuez contre contrôle conversation conviennent
convient coordinateur copie copier copies copiez copiez-en copiez-le copié copiée corbeille correct correction correspond correspondaient correspondait
correspondances correspondent correspondront corriger corrigez-le corrigé couleur coup coupe couper coupure coupé coupée courantes cours court courte courtes
couvert couverts couverture couvre couvrent couvrir coéquipier coéquipiers coût creux croissant croisées croix croyaient créant création crédible crée créer
créerait créez créez-en créez-y créé créée culte culturelle câble côté d'abord d'accueil d'accès d'activer d'actualiser d'adhésion d'afficher d'ajouter d'anciens
d'application d'approbation d'après d'argent d'arriver d'articles d'attendre d'aucune d'audio d'auditeurs d'auteur d'authentification d'autoriser d'autre
d'autres d'avance d'avancer d'avant d'avis d'avoir d'e-mail d'e-mails d'elle-même d'elles d'emplacements d'en d'encadré d'encadrés d'endroits d'enregistrement
d'enregistrements d'enregistrer d'enregistré d'ensemble d'entrer d'envoi d'envoyer d'erreurs d'espace d'espaces d'essais d'essayer d'eux d'habitude d'ici
d'illégal d'image d'images d'importation d'impression d'impôts d'installation d'internet d'interrogation d'intégrité d'invitation d'inviter d'objectif d'obtenir
d'options d'organisation d'organiser d'origine d'outils d'ouvrir d'où d'un d'une d'utilisation d'utiliser d'y d'écoute d'écouter d'écran d'écrit d'élément
d'éléments d'équipe d'étapes d'étude d'être d'œil danger dangereux dans date dates daté de dedans dehors demain demande demandent demander demandera demandes
demandez demandez-en demandez-lui demandiez demandé demandée demandées demandés demeure depuis dernier derniers dernière dernières derrière des descend
description descriptions dessin dessinerez dessinez dessous dessus destiné destinée deux deuxième devait devant devenus devez deviendra devienne deviennent
devient deviez deviner devra devrait devrez devront diagnostics dictionnaire dictionnaires difficile difficiles diffère diffèrent différemment différent
différentes différents dinka dire direct directement directives dirige diriger dirigez dis disciple discussion discussions discutez disent disparaissent
disparaît disparu disponible disponibles distinguent distinguer district dit dite dites dites-le diviser divisez divisé divisée dix dix-huit document documents
docx doigt doigts doit doit-il doivent domaine donc donne donnent donner donnez donnez-lui donnons donné données dont dossier dossiers douze drapeau droit droite
droits du durer durée dès débloque débloquer débloqué début décide décider décidez décimale décocher décoché déconnecte déconnecter déconnecté déconnexion décor
découpage découpages découpe découper découpé découpée découpés décroissant défiler défini définir définissez définissez-le définitive définitivement dégrouper
dégroupé déjà démarrage démarre démarrer démarré démonstration départ dépassent dépend déplacer déplacez-la déplacez-le déplacée déposez désactive désactiver
désactivez désactivez-les désactivé désactivée désactivées désactivés désignent désormais détaille détails détenteur déteste détient déverrouiller dézoomer dû
e-mail e-mails efface effacer effacez effacé effacés elle elle-même elles empilées emportez-le emporté empreinte empêche empêcher en encadre encadré encore
encourage endroit endroits enfant enfants enfin enfreignent enfreint enlever enlevé enlève ennemis enr enregistre enregistrement enregistrements enregistrent
enregistrer enregistrera enregistreront enregistrez enregistrez-la enregistré enregistrée enregistrées enregistrés ensemble ensuite entend entendra entendre
entendront entends entendu entendue entier entiers entièrement entourée entre entrer entrerez entré entrée entrées enverront environ envoi envoie envoient envois
envoyer envoyez envoyez-la envoyez-le envoyez-les envoyons envoyé envoyée envoyées envoyés erreur erreurs es espace esprit essai essaie essayer essayez essayé
est est-ce est-elle est-il et ethnie eu eux ex exact examine examiner examiné exclut exemplaire exemple existe existent expire expiré explication explications
explique expliquer explorer exporter exprès externe externes extraits face facile facilement factures facultatif facultative faible faire fais faisaient faisant
fait faite faites faites-en faites-la faits familiariser fassiez fassions faudra faudrait faut faute faux façon façons femme fenêtre ferme fermer fermeture
fermez fermez-le fermé fermée feront feront-ils feu feuille feuilles fiable fiche fiches fichier fichiers figure figé film films fils filtre filtrer filtres fin
final finale fini finir finissant finissent fixe fixez fixé fleuve flèche fois fonction fonctionnait fonctionne fonctionnent fonctionner fonctionnera fonctionné
foncé foncée fond font format forme forment formes formulaire formulation foules fournaise fourni fournies franchi franchie franchies frappe frères fumier fur
gardait garde gardent garder gardez gardez-la gardez-le gardé gardée gardées gardés gauche genre gens gestion glisser glissez global globe glossaire goût grand
grande grandes grandir grands-parents graphique gras gratuit grec grecque gris grise grisée gros groupe groupes guide guides guidé gère gèrent général généraux
généré gérer h habitude habituelle habituels haine handicap harcèlement haut haute hdy heure heures heureux hier histoire histoires historique historiques homme
horloge horloges hors hors-ligne huit hébraïque hébreu ici icône identifiant idée idées ignorer ignorez ignoré il illustrés ils image images impliquant implique
importance important importants importateur importation importe importer impossible imprimer imprimez-le inactive incluez inclure inclus incluse incluses inclut
inconnu inconnue incorrect incorrects indique indiquer indiqué indiquée influencé information informations informelle installations installe installer installez
installez-le installé installée instant instructions internet interrompu interrupteur interrupteurs intimidation introductions introuvable intégré inutile
inverse inverser invitant invitation inviter invitez invitez-en invitez-vous invité irréversible j j'ai jamais jaune je jeter jeton jetons jette jettent
joignez-la joindre joint jointe joue jour journée jours jouée juger jusqu'au jusqu'ici jusqu'à jusque juste key l'a l'accepte l'accepter l'acceptez l'accueil
l'accès l'activer l'activez l'adapter l'administrateur l'adresse l'affichage l'affiche l'affichent l'afficher l'afficheront l'aide l'air l'ait l'ajout l'ajoute
l'ajouter l'ajoutiez l'ambiance l'ancienne l'annuler l'année l'aperçu l'appareil l'apparence l'appelle l'appellent l'appli l'application l'apporte l'apporter
l'approbation l'approprier l'arrêt l'assistant l'attendent l'audio l'aura l'auteur l'automutilation l'autorisation l'autoriser l'autre l'avez l'avoir l'avons
l'e-mail l'effacer l'emploi l'emploient l'emporter l'en l'endroit l'enlever l'enlève l'enregistre l'enregistrement l'enregistrer l'enregistreur l'enregistrez
l'ensemble l'entend l'entende l'entendent l'entendra l'entendre l'entendront l'enverra l'envoi l'envoie l'envoyer l'espace l'essai l'essayer l'est l'exactitude
l'exemple l'exiger l'explication l'explique l'export l'expression l'extérieur l'heure l'historique l'icône l'identifiant l'identique l'ignorer l'image
l'importateur l'indique l'inscription l'instant l'intimidation l'introduction l'intérieur l'invitation l'invite l'objectif l'on l'ont l'oral l'ordre
l'organisation l'original l'outil l'ouverture l'ouvre l'ouvrir l'ouvrirez l'un l'une l'utilisation l'utilise l'utilisent l'utiliser l'y l'écart l'écoute
l'écouter l'écran l'écrire l'écrit l'éditeur l'église l'équipe l'étape l'état l'étude la laisse laisse-t-il laissent laisser laissez laissez-en laissez-la
laissez-passer laissé laissée laissées laissés lampe lance lancent lancer lancé langue langues laquelle large largeur latine le lecteur lecteurs lecture lent
lente lentement lequel les lesquelles lesquels lettre lettres leur leurs lever leçon leçons libres libérez licence licences lie lien liens lier lieu liez liez-la
liez-les ligne lignes limite lira lire lis lisent lisez lisez-le liste listes listée listées lit livre livrer livres livré livrée livrées lié liée liées liés
local locale localisation locaux locuteurs loin long longtemps longue longuement longues lors lorsque lu lue lues lui lui-même lus là là-bas légende légendes m
ma machine main maintenant mais maison mal malgré mandarin mange manière manquant manquants manque manquent marchaient marchait marche marchent marcher marché
marque marquer marques marqueur marqué marquée marqués masque masquer masquez masqué matériel mauvais mauvaise mauvaises maximum maîtres me meilleur membre
membres menaces mensuel mention mentionne mentionnent menu merci mes message messagerie messages mesure mesurer met mettez mettez-la mettez-le mettre micro
microphone mien mieux mille min minutage minute minuter minutes minuté minutés mis mise mises mobiles mode modification modifications modifie modifier modifiez
modifiez-les modifié modifiée modifiées modifiés modèle modèles moi moi-même moins mois mois-ci moitié moment moment-là moments mon monde montre montrent montrer
montreront montrez-leur montrez-lui montrons montré montrée morceau morceaux mot motdepasse mots mots-clés moutons ms murmuraient musique mère médias mélange
mémoire méthode même mêmes n'a n'accepte n'affichant n'affiche n'affichent n'agit n'ai n'aide n'ait n'allait n'allume-t-elle n'apparaissent n'apparaît
n'appartiennent n'approuvez n'arrive n'arrivez n'attend n'attendiez n'aurait n'aurez n'autorise n'avaient n'avait n'avançait n'avez n'avons n'en n'enregistre
n'entend n'entre n'envoie n'est n'existe n'importe n'indique n'ont n'ouvre n'ouvrez n'utilise n'y n'écouter n'écrivez n'était n'êtes nationalité naturel
navigateur navigation ne nettoyer nettoyé nettoyée nettoyées ni niveau niveaux nom nombre nombres nombreux nomme nomment nommer nommez-en nommé nommée noms non
normale nos notant note noter notera notes notez notez-le notification notifications notion notions notre noté notée nous nouveau nouveaux nouvel nouvelle
nouvelles nuage nudité nuire nuisible nuit numéro numéros numérotation numérotations numérote numérotent numérotée numérotées numérotés nyibol-deng nécessaire
nécessaires nécessite népalais nôtre nôtres objectif obligatoire obligatoires observateurs obtenir obtenu occupé offensant on onglet ont ont-elles options
opérations orale orange ordinateur ordre oreilles organisation organisations organizations orientation originale originales orthodoxe orthodoxes ou oublie oublié
oui outil outre ouvert ouverte ouvertes ouverts ouverture ouvrables ouvre ouvrent ouvrez ouvrez-le ouvrir où p page pages pair pairs paix par paragraphe
paragraphes parallèle paramètres parce parcourir parcours pareil pareilles parfois parle parlent parler parleront parlez parlée parmi part partage partageant
partagent partager partagez partagez-le partagé partagée partagées partagés partenaires partent partez parti partie partiel parties partir partira partiront
partout parvient pas passage passages passant passe passent passer passez passé passées passés patienter pause pays peinture pendant pense pensez pensez-vous
perd perdre perdu perdue perdues perdus permet permettent permettre permis permission permissions personnalisé personne personnes pertinent petit petite petites
petits peu peuple peuples peut peut-il peut-être peuvent peux pharisiens phase photo photos phrase phrases pisin pistage pitié pixels pièces place placer
placerait placez placé placée placés plan plaît plein pleine pleines plupart pluriel plus plusieurs plutôt poignée point pointe pointez pointez-le pointillées
pointillés points politique portable porte porter portée pose possible possibles posées potable pour pourquoi pourra pourrait pourrez pourriez-vous pourront
poursuive pouvez pouvoir pouvons premier premiers première prend prendrai prendre prenez prenne prennent prenons presque principale principaux priorité pris
prise privée privées probable problème problèmes prochain prochaine proche proches produit profil programme programmes programmeur progression progrès projet
projets propos propose proposer proposez proposition proposé proposée proposés propre propres propriétaire protestante protestantes protège protégée prouver
provisoire provisoires proximité près précis précise précédent précédente précédentes précédents préparation prépare préparent préparer préparé présent
présentation présents prévenez prévenons prévenu prévenue prévenus prévient prévisualiser prévu prévue prévus prêt prête prêtes prêts psaume psaumes pts pu
public publication publications publicité publie publient publier publiez publiez-le publiiez publique publiquement publié publiée publiées publiés puis puisse
puissent puissiez puits pâle pâles père péché pénétrer périmés période qu'a qu'après qu'aucun qu'avec qu'elle qu'elles qu'en qu'enregistrée qu'il qu'ils
qu'observateur qu'on qu'un qu'une qu'utilise quand quatre quatre-vingt-dix-neuf que quel quelle quelles quelqu'un quelque quelques quelques-uns quels question
questionnaire questions qui quiconque quinze quitte quitter quittez quitté quoi quêtes raconte raconter raconté raison raisonnement raisons rajouter ralentissez
rallumez ramène rangé rangés rapide rapidement rappel rapport rapports recalculé recevez recevoir recevra recevrez recevront rechargez recherche recommandation
recommandations recommande recommander recommandez recommandez-en recommandé recommandée recommandées recommandés recommence recommencer recompte reconnecter
reconnectez-vous recours recueilli recueils recule redemander redevenir redire redisent redit redites redonniez redémarre redémarrer redémarrez refaire refait
refaites refaits refermer refont refuser refusera refusez refusez-la refusé refusée refusées regarde regarder regardons regardé registre regroupe regrouper
rejoignant rejoigne rejoignent rejoignez rejoindre rejoindrez rejoint relancer relie reliez religion remarques remarquez remarqué remet remettre remis remonte
remonter remplace remplacées rempli remplir remplis remplissez remplit rencontre rencontrera rend rendent rendrait rends rendu renomme renommer renommé renoncez
renoncé renouveler renouvelée renvoie renvoient renvoyer renvoyée repart reprend reprendra reprendre repris repères respecte respecter responsable responsables
ressemble ressemblent ressource ressources restante restantes restants restaurer restaurée reste restent rester restitution retard retenir retenu retient retire
retirer retirez retirez-la retirez-le retiré retirée retirées retirés retour retourne retourner retournez retourné retrait retravailler retravaillez-le
retravaillé retrouver retrouvez revenez revenir revenu revenue revenus revient revoir reçois reçoit reçoive reçoivent reçu reçue reçues reçus rien risque roi
rouge route rouvre rouvrir russe rythme règles récemment récent récente récents réception récit récits récupérer rédiger réduisez-le réel réenregistrée réessaie
réessayer réessayez réessayé référence références région réglages régler réglé réglée réinitialiser réinitialisé réinstaller réinstallé répandrai répartissent
répond répondent répondez répondons répondre répondront répondu réponse réponses réseau réserve réservés résolution résultat résumé rétabli rétablit
rétrotraducteur rétrotraduction rétrotraduire rétrotraduite réussie révoquez-le réécouter rôle rôles s s'active s'additionnent s'affiche s'affichent s'affichera
s'afficheront s'agit s'ajoute s'ajoutent s'appelle s'appelle-t-elle s'appelle-t-il s'applique s'appliquent s'approchaient s'approche s'arrangent s'arrête
s'arrêter s'assied-il s'en s'envoie s'est s'est-il s'il s'ils s'inverse s'ouvre s'ouvrent s'ouvrir s'ouvrira s'y s'écoulent s'écoute s'était s'éteigne s'être sa
sache sachent sachiez sagesse sais saisir saisissez saisit sait salut salé sans sauf sauvegarde sauvegarder sauvegardes sauvegardez sauvegardez-le sauvegardé
sauvegardée sauvegardées sauvegardés savez savoir savons scanne scannent scanner scanneront scannez scannez-la scannez-le scanné schéma se seconde secondes
secours secret secrète section sections segment sel selon semaine semaines semble sens sera serait serez seront seront-ils sert serveur servi service services
ses session seul seule seulement seules seuls sexe sexuel sexuelle si sien sienne siennes siens signale signalement signalements signaler signalez signalez-le
signalons signalé signalée signifie silence simple simples simplifié sinon site sites six slave soient soin soit sollicité son sonne sont sont-ils sorte sortie
soudanais souhaite souhaitez souligné soulignés soumet source sous soutiens souvent soyez spam stabilisent stabilisé standard stockage stop structure suffit
suggère suggéré suggérée suggérées suggérés suis suit suite suivaient suivait suivant suivante suivantes suivent suivez suivre suivront sujet superpose
suppression supprime supprimer supprimez supprimons supprimé supprimée supprimées sur surlignés surveiller survenu suspendu synchronisation synchronise
synchronisent synchroniser synchronisé synchronisés synodale séance sécurisée sécurité sélectionne sélectionner sélectionnez sélectionnées sélectionnés
séparateur séparée séparément série séries sûr sûre sœurs ta tableau tablette tablettes tableur taille tant tape taper tapez tapez-le tapé tapée tard tas te tel
telle telles tels temps terme termes termine terminent terminer terminez terminez-la terminé terminée terminées terminés terrain terrorisme tes texte textes
tient tirets titre titres toi tombe ton total totale touche toucher toucherez touches touchez touchez-en touchez-la touchez-le touchez-les touché touchés
toujours tour tourne tous tout toute toutes traditionnel traducteur traducteurs traduction traductions traduira traduire traduisent traduisent-ils traduisez-vous
traduit traduit-elle traduits train trait traiter traitons traits traité traitées transforme transfère transférer transféré transmettre transmis transmise
transporter travail travaille travaillent travailler travaillera travaillera-t-elle travaillez travailliez travaillé trente trente-cinq trente-deux trente-quatre
trente-trois trié trois trompe trop trouvaient trouve trouvent trouver trouvera trouverez trouveront trouvez trouvez-la trouvé trouvée trouvées trouvés très tu
turquoise type types tâches télécharge téléchargement téléchargements téléchargent télécharger téléchargez téléchargez-le téléchargé téléchargée téléchargés
téléphone téléphones tête tôt un une urgent usage utile utilisation utilise utilisent utilisent-ils utiliser utilisez utilisez-en utilisé utilisée utilisées
utilisés v va vais valeurs valide valider validé validée validés vas vaut venant vendez vendre venez veniez venir vente venu verra verrez verront verrouiller
verrouillée verrouillées vers verset versets versification version versions vert verte veulent veut veux via vide vides vidéo vidéos vie viendra viennent vient
village violence vise visible visite vite vitesse vocabulaire vocal vocale vocales vocaux voici voie voient voilà voir vois voit voix volet volume volé vont
vont-ils vos votes votre voudrais voulais voulez voulez-vous vous vous-même voyez voyons vrai vraie vraiment vu vue vues vérificateur vérificateurs vérification
vérifications vérifie vérifient vérifier vérifieront vérifiez vérifié vérifiée vérifiées vérifiés vôtre vôtres web xlsx y zip zoomer à ça écart échelle échoué
économiser écoutant écoute écoutent écouter écoutez écoutez-le écoutez-les écouté écoutée écran écrire écris écrit écrite écrits écrivant écrivez écrivez-le
écrivez-les écrivons éditeur église éloignées éloignés élément éléments émet époque équipe équipes équivalent érythréenne établir étaient étais était étant étape
étapes état éthiopienne étiez étoile étudie étudier été évangélique êtes être
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['es'] from regexp_split_to_table(btrim($w$
a abajo abarca abarcar abierta abiertas abierto abra abran abras abre abren abreviatura abriendo abrieron abrir abrirla abrirlo abrirse abrirá abriste abrió
abuelos acabas acaben acabó acceso account acepta aceptable aceptados aceptar aceptarla aceptarlo aceptarán aceptarás aceptas acepte acepten acepto aceptó acerca
acercar acercaron acompaña acompañan acotar action activa activadas activado activados activar activarlo activaron activas active actives actividad activo
activos activó actual actuales actualices actualiza actualizaciones actualización actualizada actualizadas actualizado actualizando actualizar actualizarla
actualizarse actúa acá acéptala adapta adaptación adaptado adaptar adaptarla adecuado adelantados adelante además adentro adivinar adjunta administra
administrador administradores administran administrar adversarios advertencia adónde afecta afuera agarre agente agrega agregada agregadas agregado agregados
agregan agregando agregar agregaremos agregarla agregarle agregarlo agregas agregaste agregue agreguen agregues agregó agrupa agrupan agrégala agrégalo ahora
ahorrar ahí ajustan ajustes al alcance alcanzar alcanzaron alegran alejar algo alguien alguna algunas alguno algunos algún alinea alinear allá allí
almacenamiento alrededor alta alternativas alto ambas ambiente ambos amenazas amigo ancho ancianos anillo anota anotada anotado anotar anotará anotas anotó ante
anterior anteriores antes antigua antiguo antiguos anuncios apaga apague apagó aparece aparecen aparecer aparecerá aparecerán aparezca apartada apartadas
apartado apartar apartarlo aparte apartó apiladas aplica aplicación aplicada aplican aplicar app apps aprender apretar aprobación aprobada aprobado aprobados
aprobarse aprobó aproximada aprueba apruebas apunta apúntala aquel aquello aquellos aquí archiva archivada archivadas archivado archivo archivos archívala
ardiente armas armes arregla arreglan arreglar arreglarlo arregle arreglos arrepiente arriba artículo artículos ascendente asegurarte asentado asientan asignado
asignar asistente aspecto así atacar ataques atascada atascadas atascado atención atrapados atrasados atrás audio audios aunque autenticación autolesiones
automáticamente autor autoridades avance avanza avanzado avanzados avanzan avanzar avanzas avanzó averiguan avisa avisamos aviso avisos avísale ayer ayuda ayudan
ayudando ayudar ayudarte ayudará ayudaría ayudas ayudaste ayude azul añade añaden añadido añadió año años aún baja bajar bajo banda bandeja bandera barra barras
barre bastante batería biblioteca bien bienvenida bilingüe blanco bloc bloque bloquea bloqueada bloqueadas bloqueado bloqueados bloquear bloquearlo bloquearte
bloqueaste bloqueos bloquéala borde bordes borra borrado borrador borradores borramos borran borrar borrarlo borrarlos borrarse borraría borre borró botella
botones botón breve buen buena buenas bueno buenos busca buscando buscar buscarla buscarlo busque bíblicas bíblico bíblicos búsqueda cabe caben cable cada
calcula calculadora calcular cambia cambiada cambiadas cambiado cambian cambiando cambiar cambiarla cambiarlas cambiarle cambiarles cambiarlo cambiarlos
cambiaron cambiará cambias cambiaste cambio cambios cambié cambió caminaban caminata camino campana campo campos canal canciones candado canon cantidad cantos
capas captura capítulo capítulos caracteres carga cargado cargador cargan cargando cargar cargarla cargaron cargo cargó carpeta carpetas casa casi casilla caso
católicas celular cerca cercano cercanos cerrada cerrado cerrar cerrarlo cerró charis chat cien cierra cierres cifras cinco ciérrala claro clave claves clic
cobertura cobradores coincida coincidan coincide coinciden coincidencias coincidieron coincidir coincidirán coincidió cola colaboradores colecciones coloca color
columna columnas come comentario comentarios comienza comienzo como compara comparado comparar comparta compartan compartas comparte comparten compartes
compartida compartidas compartido compartidos compartiendo compartir compartirlo compartirse compañero compañeros compilación completa completamente completar
completas completo completos completó comporta comportamiento comprar comprendo comprobaciones comprobación comprobado comprobar comprobarla comprobarlo
comprueba computadora compártelo comunes comunicarte comunidad comunitaria comunitarias con concepto conceptos concierne concreto concretos condiciones conecta
conectada conectado conectan conectar conectarse conecte conecten conectes conectó conexión confiar configura configuración configurada configurado configurados
configuran configurar configurarla configuras configuró confirmado confirmar confirmaros confirmes confirmó congeló conjunto conmigo conoce conocemos conoces
conocido conozco conseguir conseguirlo conseguiste conserva conservan conservar conservarlo conservaron conservas conservó consigue construir consultor
consultores consérvalo contactar contado contados contando contar contenido contiene contienen contigo continuación continuar continúa contra contraseña
contraseñas control contó conversaciones conversación conversen convierte convierten convirtieron conéctalo coordinador copia copiada copiado copiar copiarla
copiarlo copias copie corrección correcta correctamente correctas correcto correctos corregidas corregir correo correos corresponda corresponde corrigió
corrígelo corta cortado cortar cortas corto cortó cosa cosas costo costumbre crea creada creado crear crearía creas crece crecer crees creo creía creó cruzadas
crédito cuadro cual cualesquiera cualquier cualquiera cuando cuanto cuatro cubierto cubiertos cubra cubre cubren cubrió cuenta cuentan cuentas cuesta
cuestionario culto cultural cumple cumplen cumplir cupieron curso cuya cuyas cuyo cuál cuáles cuándo cuántas cuánto cuántos cálculo cámara cámbialo círculo
código códigos cómo cópiala cópialo d da damos dan dando dar darla darle darlo darnos darte das datos dañada dañado dañados dañar dañino daño de deba debajo debe
deben debería debes debió debías decide decides decidir decidirlo decimal decimos decir decirla decirle decirlo decirlos decirnos dedo dedos definir definirlo
deja dejadas dejado dejan dejando dejar dejarla dejarlas dejarle dejarlo dejarlos dejaron dejarte dejará dejarán dejas dejaste deje dejen dejes dejó del delante
demasiadas demasiado demasiados demostrar demás dentro denunciamos depende derecha derecho derechos desactiva desactivada desactivadas desactivado desactivar
desactivarlo desactives desactivó desactualizadas desactívalas desactívalo desagrupado desagruparlo desaparece desaparecen desapareció desbloquea desbloquearlo
descarga descargado descargados descargan descargando descargar descargara descargarla descargarlas descargarlo descargarse descargas descargaste descarguen
descargó descarta descendente desconocida desconocido descripciones descripción descárgalo desde desfase deshacer deshacerlo deshazlo deshecho deshizo desliza
deslízala desmarcarlo desnudos despacio después destrabar desvincula desvincularlo detalle detalles detener detenerla detenerse detenido detenla determina
detiene detrás detuvieron detuvo devolverla di diagnósticos dibuja dibujar dibujarás dibujo diccionario diccionarios dice dicen dices dicha dichas dicho
dieciocho diez diferencia diferente diferentes difiere difieren difícil difíciles diga digan digas digital dijeron dijiste dijo dile dilo dinka dio dirección
directamente directo dirige diriges dirigir dirán discapacidad discontinua discontinuas discípulo disponible disponibles dispositivo dispositivos distinguen
distinguir distinta distintas distintos distrito divida dividan divide dividen dividido divididos dividir dividirla dividirlo dividirlos divisiones divisor
diálogo doce documento documentos docx dominio donde dondequiera dos dueño dura durante durar dárselo dártela dé déjala déjale déjalo día días dígitos dónde e
echa editar editarla editarlo editor editorial edítalas ej ejemplo el elección electrónico elegida elegidas elegido elegidos elegir elegirla elegirlo elegirás
elegiste elemento elementos elige eligen eliges eligiendo eligió elija elijan elijas elijo elimina eliminada eliminadas eliminado eliminar eliminarla eliminarlo
eliminaron eliminarse eliminó ella ellas ello ellos elígelo emparentados empezada empezado empezando empezar empezaste empezó empiecen empieza empiezan empiezas
en encajan encaje encargo encender encenderlo encendida encendido enchufar enciende encima encontradas encontrado encontramos encontrar encontrarla encontrarlo
encontrarlos encontraron encontrará encontró encuentra encuentran encuentre encuentren encuentro encuéntralo enfrente enlace enlaces enlaza enlazado enlazados
enlazan enlázalos enseguida entender entendieron entendiste entendió entendí entienda entiendan entiende entienden entiendo entonces entra entrada entradas
entrado entrar entrara entraron entrarás entraste entre entrega entregado entregados entregando entregar entró enviada enviadas enviado enviados enviamos
enviando enviar enviarla enviarlo enviarlos enviaron enviarse enviarte enviará enviarán envió envía envíala envíalo envían envías envíe envíes envío equipo
equipos equivalente equivocado equivocarse era eran eres eritrea error errores es esa esas escala escanea escaneado escanean escanear escanearlo escaneaste
escanee escaneen escanéala escenario escribas escribe escribes escribiendo escribimos escribir escribirlo escribiste escribió escrita escritas escrito escríbela
escríbelas escríbelo escucha escuchado escuchan escuchando escuchar escucharla escucharlo escucharon escuchará escucharán escuchas escuche escuchen escuches
escucho escuchó escáner escúchala escúchalo escúchalos ese eslava eso esos espacio espacios espectador espera esperaba esperabas esperan esperando esperar
esperarlo esperándote esposa esquema esquina estaba estaban estabas estable estado estar estará estas este estiércol esto estos estoy estructura estudia estudias
estudio está están estándar estás esté estén estés etnia etíope evaluarlo evangélica exacta excepto exige existe explica explicación explicar explora explorar
exploras exportación exportar externo externos facturas falla fallidos falló falso falta faltan fariseos fase favor fecha fechas fiel fija fijarlo fila filas
filtrar filtro filtros fin final flecha flujo flujos fondo forma formas formato formulario foto fotos fragmento fragmentos franja frase frases frecuencia
frenando fue fuego fuente fuera fueron funciona funcionaba funcionan funcionando funcionar funcionará funcione funcionen funcionó función futuro fácil generadas
general generar gente gestiona gestionar gestión gira global globo glosario grab graba grabaciones grabación grabada grabadas grabado grabadora grabados graban
grabando grabar grabarla grabarlas grabarlo grabaron grabarse grabará grabarán grabas grabaste grabe graben grabes grabó gracias gramatical grande grandes
gratuito griega griego gris grupo grupos grábala gráfico guarda guardada guardadas guardado guardados guardan guardando guardar guardarla guardarlas guardarlo
guardarse guardas guardaste guardes guardó guiones gusta gustaría gusto guárdala guárdalo guía guías género h ha haberse habitual habituales habla hablada
hablando hablantes hablar habrá había hace hacen hacer hacerla hacerlas hacerlo hacerse hacerte haces hacia haciendo hacía hadiyya haga hagamos hagan hagas hago
han hará harán haría has hasta hay haya hayan hayas haz hazlo hdy he hebrea hebreo hecha hechas hecho hechos hermana hermanas hermano hermanos hice hicieron
hicimos hiciste hijo hijos historia historial historias hizo hoja hojas hola hombre hora horas horno hoy hubo hueco huella hábiles icono idea ideas idioma
idiomas iglesia iglesias ignora ignorar ignorarla igual iguales ilegal ilustradas imagen importación importador importante importantes importar imposible
impresión imprimir imprímelo impuestos imágenes inactivo inactivos incluida incluidas incluido incluir incluirla incluiste incluso incluya incluyas incluye
incluyen incumple incógnito indica indicado influyó información informado informal informe informes inglés inicia iniciada iniciado inicial iniciar iniciarla
iniciarás inicias iniciaste inicies inicio inició inmediato insignia instala instalaciones instalación instalada instalado instalar instales instante
instrucciones instálalo integridad intenta intentar intentarlo intento intentos intentándolo intentó internet interrogación interruptor interruptores
intimidación introducciones introducción inténtalo inversa invertir invita invitación invitado invitar invitarlas invitaron invitas invite invitó involucre ir
irá irán irás izquierda jamás juntas junto juntos justo juzgar key la lado lados larga largo las latina le lea lecciones lección lectores lectura lee leen leer
leerla leerlo leerlos lejos lengua lenguas lenta lento les letra letras levantarlo leyenda leyendas leyendo leyeron leído libera libres libro libros licencia
licencias ligada ligadas ligado ligados limpia limpiar limpiaron limpias limpio limpió lista listado listas listo listos llama llamada llamado llaman llamar
llave llega llegado llegan llegando llegar llegara llegaron llegará llegue llegó llena llenar llenarla llenas lleno llenó lleva llevan llevar llevarlo lleve
llevó llévalo lo local locales logro logros los luego lugar lugares lámpara léelo líder líderes límite línea líneas m madre maestros mal mala malas malo mandarín
manera maneras mano mantener mantiene mantienen mantienes mantén mapa mapas marca marcada marcadas marcado marcador marcados marcar marcarlo marcas marcaste
marcha marcó marques material mayor mayoría mañana me media medida medios medir mejor memoria menciona mencionan menos mensaje mensajes mensual menudo menú mes
meses meta mezcla mi micrófono miembro miembros mientras min minuto minutos mira miramos mirar mires miró mis misiones misma mismas mismo mismos mitad modo modos
momento momentos monedas montón morada mostramos mostrando mostrar mostrarlo mostrarlos mostrarse mostrarte mostrará mostrarán mostró motivo mover moverla
moverlo movida ms mucha muchas mucho muchos muestra muestran muestras muestre mueve mueves mujer multiplicada multitudes mundo muy muéstrale muéstrales muévela
muévelo máquina márcalo más máximo método mí mío móviles música nacionalidad nada nadie natural navegador necesario necesita necesitamos necesitan necesitarás
necesitas necesite necesites necesito negrita negro nepalí ni ninguna ninguno ningún nivel niveles niño no noche nombra nombran nombrarlo nombraste nombre
nombres normal normalmente nos nosotros nota notar notas notaste notes noticias notificaciones novedad novedades noventa nube nuestra nuestras nuestro nuestros
nueva nuevas nueve nuevo nuevos numera numeraciones numeración numerada numeradas numerado numerados numeran nunca nyibol-deng número números o obligatoria
obligatorias obligatorio observadores obtener ocho oculta ocultan ocultar ocultarla ocultarlo ocultarlos ocultes oculto ocultó ocupa ocupado ocurrir ocurrió odia
ofensas ofensivo oferta ofrece ofrecen ofrecer ofrecerles ofrecerlo ofreces ofrecido ofreció ofrezcan oh oiga oigo ojo olvida olvidaste omite omitir opcional
opciones opción operaciones opinión orden ordena ordenada ordenadas organicen organiza organizaciones organización organizations orientación orientarte origen
original originales ortodoxa ortodoxas os oscura oscuro otra otras otro otros ovejas oye oyen oyente oyentes oídos oír oírla oírte p padre palabra palabras panel
pantalla papelera para paradas parece parecida parecido parecidos parezca parte partes partir partió pasa pasaje pasajes pasan pasando pasar pasarlo pasaron
pasas pase paso pasos pastor pasárselo pasó patrón pausa pausar pausaron pausas pausó pautas país países pecado pedida pedido pedidos pedir pedirla pedirle
pedirlo pedirte pedirá pediste pedírselo pega pegar pegarlo peligro película películas pena pendiente pendientes pequeña pequeñas pequeño pequeños perder perderá
perdida perdido perdieron perdió perdí perdón perfecto perfil permanente permiso permisos permite permiten permitido permitir permitirlo permitió pero persona
personalizado personas pertenece pertenecen período períodos pesa pesan pesar pestaña pida pidan pidas pide piden pides pidieron pidió pie piedad pierde pierden
pierdes pintura pisin plan plantilla plantillas plata plazo plural pocas poco pocos podemos poder podrá podrán podrás podría podrías política pon pondría pone
poner ponerla ponerle ponerles ponerlo ponerte pones ponga pongo ponle ponlo ponte por porque posible posterior pozo pregunta preguntar preguntará preguntas
pregunte preguntó pregúntale prepara preparación preparan preparando preparar prepararlas preparó prepáralo presionada presionado presiono prestar previa primer
primera primero primeros principal principales principio privacidad privada probable probado probar probarla problema problemas probé probó produce programa
programador programas progreso promueva promueve pronto propia propias propio propios propósito protege protegida protestante protestantes proyecto proyectos
prueba pródigo próxima próximo próximos pts publica publicaciones publicación publicada publicadas publicado publican publicar publicarla publicarlas publicaron
publicas publicaste publicidad publicó publique publiquen publiques publícalo pudiera pudieron pudimos pudo pueblo pueblos pueda puedan puedas puede pueden
puedes puedo pues puesta puesto pulsado pulsar punteado punto puntos pusiste página páginas párrafo párrafos pégalo pídele pídesela pídeselo píxeles pública
públicamente público que queda quedan quedar quedarte quedará quedas queden quedó quejaron quepa quepan quien quienes quieras quiere quieren quieres quiero
quince quita quitan quitar quitarla quitarle quitarlo quitarlos quitaron quitaste quitó quizás quién quiénes qué quítala quítalo rango rastreo rato razonamiento
razones razón real rechazada rechazado rechazados rechazarla rechazará rechazó recházala recházalo reciba reciban recibe reciben recibes recibidas recibidos
recibiendo recibieron recibir recibirla recibirlo recibirá recibirán recibió recibo reciente recientes recomendaciones recomendación recomendada recomendadas
recomendado recomendar recomendarlo recomienda recomiendan recomiende recomienden recordar recordatorio recorrido recta recuadro recuadros recuerda recupera
recuperado recuperarla recuperarlas recuperaron recuperó recurso recursos red reemplaza reemplazan reemplazaron referencia referencias registra registrado
registrar registro registros reglas regresó rehacerla rehaz reinicia reiniciar reinstala reinstale relacionado relacionados relato religión relleno reloj relojes
renovar renovarlo renueve renunció reparten repasar reporta reportar reportarla reportarte reporte reportes reportó representan reproducción reproduce reproducen
reproducido reproduciendo reproducir reproducirlo reproductor reprodujo resaltan reserva reservados resolución resolvió respaldo respecto responda respondan
responde respondemos responden responder responderla respondida respondidas respondido respondidos respondieron respondió responsable respuesta respuestas
respóndela respóndelas restablece restablezca restantes restaurar restaurarla restaurarlo restauró resto resultado resumen retira retirada retirar retirarlo
retiró retomó retrocede retrotraducción retrotraduce retrotraducir retrotraducirla retrotraductor reuniendo revierte revisa revisada revisado revisan revisando
revisar revisarla revisarlas revisarlo revisará revisarán revisas revise revisen revises revisiones revisión reviso revisor revisores revisó revocarla revócalo
rey ritmo roban robaron rodeado roja rojo rol roles rompe rompió ruido rusa ruta rápida rápido río s sabe sabemos saben saber sabes sabiduría sabor saca sacadas
sacar sacarlo sacaron sal salada sale sales salga salir saliste salió salmo salmos salta saltar saltarla saltó salvo se sea secciones sección secreta segmento
seguimiento seguir seguirla seguirlo seguirá seguirán segunda segundo segundos segura seguridad seguro seguros seguía seguían según seis selecciona seleccionadas
seleccionar selección semana semanas sencillas sentido sentidos sepa sepan separado separador sepas ser servicio servicios servidor será sesión sexo sexual señal
si sido siempre siendo sienta siento siete siga sigan significa significado significan signo sigue siguen sigues siguiente siguientes silencio simple
simplificado sin sincronicen sincroniza sincronización sincronizado sincronizan sincronizando sincronizar sino sirve sirven sistema sitio sitios sobre socios
sola solamente solas solicitud solicitudes solo solos sombreada sombrear somos son sonando sonido soy su suba suban sube suben subida subidas subido subiendo
subieron subir subirlo subirse subirá subiste subiéndose subió subrayada subrayadas sudanés suele suelta suena suficiente sugerencia sugeridas sugerido sugiere
sugieres suma suman sus suspendida suya suyas suyo suyos sé sí símbolo símbolos sólidas sólo súbelo súbelos tabla tableta tabletas tachada tal taller tamaño
también tampoco tan tantas tanto tarda tardando tardar tarde tardó tareas tarjeta tarjetas te teclado teclas teléfono teléfonos tendrá tendrán tendrás tendría
tendrías tenemos tener tenerla tenerlo tenga tengan tengas tengo tenido tenla tenue tenues tenía tenían tenías tercera termina terminada terminado terminados
terminan terminar terminarla terminarlo terminará terminas termine termines terminó termínala terrorismo terráqueo texto textos ti tiempo tiempos tienda tiene
tienen tienes tipo tipos tiran toca tocar tocarla tocarás tocas tocaste toco toda todas todavía todo todos token tokens toma tomaron toque toques torre total
totales trabaja trabajados trabajan trabajando trabajar trabajará trabajas trabajaste trabajo trabajos tradicional traducciones traducción traduce traducen
traduces traducidos traducir traducirá traductor traductores trae traemos traen traer traerlas traerlo transmitiendo tras trasladar trasladó trata tratan tratar
través trayendo treinta tres tu turno tus tuve tuviera tuviste tuya tuyas tuyo tuyos término términos título títulos tócala tócalo tócalos tú u ubica ubicación
ubicada ubicadas ubicado ubican ubicó un una unas une unen unes uniendo unir unirlo unirme unirse unirte unirás uniste uniéndose unió uno unos urgente usa usado
usan usar usarla usarlo usas usaste use usen uses uso usted ustedes usuario usó v va vacía vacío vacíos vale valen valores vamos van varias varios vas vayas ve
vea vean veas veces velocidad vemos ven vence venció vendas vender venderlo venir ventana veo ver verdad verdadera verde verdes veredicto verificaciones
verificación verificada verifican verificar verificó verla verlas verlo verlos verse versificación versiones versión versículo versículos verá verán verás ves
vez viajar vida video videos viejo viendo viene vienen vincula vinculada vinculadas vinculado vincular vincularlo vincularse vincule vincules vinculó vincúlalo
viniste vino violencia visibles visita vista vistazo viste vivo vocabulario voces volver volverá volverán volvió volví votos voy voz vuelta vuelto vuelva vuelvan
vuelvas vuelve vuelven vuelves vuelvo válida válidas válido vídeo vínculo vínculos web xlsx y ya yo zip zona ábrelo ámbar él ésta ítem última últimas último
últimos únela únete única único
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['pt'] from regexp_split_to_table(btrim($w$
a aba abaixo aberta abertas aberto abertos abra abram abrange abre abrem abri-la abri-lo abri-los abrindo abrir abriram abriu acabem acabou account aceita
aceitado aceitando aceitar aceitas aceite aceitem aceito aceitou aceitável acerta acesa acessado acessar acesso acha achei acho acima acompanha acompanham
acompanhe acontece acontecem acontecendo acontecer aconteceram aconteceu acontecido aconteça acreditavam acrescenta acrescentar acrescente action adapta adaptado
adaptar adaptação adaptá-lo adiantada adiantadas adiantados adiante adiciona adicionada adicionadas adicionado adicionados adicionam adicionando adicionar
adicione adicionou adicioná-la adicioná-lo adivinhar administra administrador administradores adotaram adversários afastar afetado age agente agora agrupa
agrupar aguarda ai ainda ajuda ajudando ajudar ajudarem ajudaria ajudas ajudou ajudá-los alcance alcançada alcançados aldeia alfarroba algo algum alguma algumas
alguns alguém ali alinha alinhada alinhado alta alterado alterados alterações altere alterna alterou alto alça além amanhã amarelo ambiente ameaças amigo
amostras analisa analisar anciãos andamento andando anel anexada ano anos anotação anterior anteriores antes antiga antigas antigo antigos análise anônima
anúncios ao aos apaga apagada apagado apagados apagamos apagar apagou apague apagá-lo apagá-los aparece aparecem aparecendo aparecer aparelho aparelhos
aparentados apareça aparência apenas aperto aplica aplicado aplicar aplicativo aplicação apoiadores aponta aponte app apps aprender apresentação aprova aprovada
aprovado aprovados aprovação aprove aprovou aproximada aproximar após aquela aquelas aquele aqui aquilo ar arde armazenamento arquivada arquivado arquivados
arquive arquivo arquivos arraste arrumar artigo artigos as assim assistente assuma assume assumir assunto atacar ataques atenção ativa ativado ativar ative
atividade ativo ativos ativou ativá-lo atrasados através atribuir atrás atual atualiza atualizada atualizado atualizados atualizando atualizar atualização
atualizações atualize atualizá-lo até autenticador automaticamente automutilação autorais autores autoridades avaliar avaliação avança avançam avançar avançou
avisa avisado avisar avise aviso avós azul aí backup backups baixa baixada baixadas baixado baixados baixando baixar baixe baixei baixem baixo baixou baixá-la
baixá-las baixá-lo balão bandeira barra barras base bastante bateria bem biblioteca bilíngue bloco bloqueada bloqueadas bloqueado bloquear bloqueie bloqueios
bloqueou boa boas boas-vindas bom borda bordas botão botões branca branco breve briefing bullying busca buscar bíblicas bíblico cabe caber cabo cada cadeado cai
cair caiu caixa caixas calculada calculadora calcular camadas caminhada caminho caminhos campo campos canal cancelada cancelado cancelar canto captura capítulo
capítulos caracteres carrega carregado carregador carregam carregando carregar carregaram carregou cartão cartões casa caso católicas cedo celular celulares cena
cenário cerca certa certas certeza certo chama chamada chamado chamados chamam charis chave chaves chega chegam chegando chegar chegaram chegou chegue cheia
cheias cheio chip cima cinco cinza citam claras claro clicar clico cliquei coberta cobertas cobertura cobrar cobre cobrem cobrir cobriu coisa coisas colar cole
colega colegas coleções coloca colocada colocado colocados colocam colocar colocá-la coloque colorida colorido colorir coluna colunas com combina combinam
combinar comece comecem comentário comentários começa começada começado começam começando começar começarem começo começou comigo como compara comparado comparar
compartilha compartilhada compartilhadas compartilhado compartilhados compartilham compartilhamento compartilhando compartilhar compartilhe compartilhem
compartilhou compartilhá-lo completa completas completo comportamento comprido computador comunidade comuns conceito conceitos concluem conclui concluir
concluída concluídas concluído concorda condições conecta conectado conectam conectar conectarem conecte conecte-o conectou conexão confere conferida conferir
conferência confiar configura configurada configurado configurados configurar configuração configurações configurou configurá-la confira confirmado confirmar
confirmou confiável conforme confuso conhece conhecemos conhecido conheço conjunto conjuntos consegue conseguem conseguimos conseguir conseguiram conseguiu
consertar consigo consultor consultores conta contada contadas contado contados contagens contam contando contar contas contatar contato contexto conteúdo
continua continuam continuar continue contorno contra controle contém contêm conversa conversas conversem convidada convidado convidando convidar convide
convidou convite convosco coordena coordenador coordenar copia copiado copiar copie copie-o copiá-lo cor correspondam corresponde correspondem corresponder
corresponderam correspondeu correta correto correção correções corrigida corrigir corrija corta cortado cortar costuma costume couber couberam cresce crescente
crescer crescido cria criada criado criança criar criaria crie criou cruzadas crédito cuida cuidar cuja cujas cujo culto cultural curta curto curtos cá câmera
cânon cânticos círculo código códigos cópia cópias d da dados dali damos dando danificado danificados daqui dar das data datas de debaixo decida decide decidir
decimal decorar decrescente dedo dedos deficiência defina define definida definido definir definiu deixa deixada deixadas deixado deixam deixando deixar deixaram
deixarem deixaria deixe deixe-a deixem deixou deixá-la deixá-los dela delas dele deles demais demonstração demora demorando demorou dentro denunciada denunciado
denunciamos denunciar denuncie denunciou denunciá-la denúncia denúncias depende depois der desagrupado desagrupar desaparece desaparecem desapareceu desativa
desativada desativadas desativado desativados desativar desative desativou desatualizado desbloqueado desbloquear desbloqueia descarta descobre descobrem
desconecta desconectado desconectá-lo desconhecida desconhecido descrição descrições desde desenhar desenhe desenho desfazer desfaça desfeita desfeito desfez
desligadas desligado desligados desligar desligou desligue deslize deslize-a desmarcado desmarcar dessa desse desses desta destacados destaque destas deste
destes detalhe detalhes deu deva devagar deve devem deveria devia dez dezoito dia diagnósticos diante dias dica dicionário dicionários diferenciam diferente
diferentes diferença difíceis difícil diga digita digitada digitado digital digitar digitação digite digitou diminua dinca direita direito direitos diretamente
direto diretrizes disponíveis disponível dispositivos disse disser disseram disso distinguir disto distribuem distrito dita ditas dito divida divide dividi-lo
dividi-los dividida dividido divididos dividir divisor divisória divisões diz dizem dizer do documento documentos docx dois domínio dono dos download downloads
drive duas dura durante dá dá-la dá-lo dão dê dígitos e e-mail e-mails economizar editar edite-os editor editora editá-lo ela elas ele eles em embaixo embora
empilhadas encaixado encaixam encerra encerrada encerrado encerrou enche encontra encontrada encontradas encontrado encontrados encontram encontramos encontrar
encontraram encontrarem encontre encontrem encontro encontrou encontrá-la encontrá-lo encontrá-los endereço endosso engano enquanto entenda entendem entender
entenderam entendeu entendi entendo entra entrada entrado entram entrando entrar entrarem entre entregando entregar entregue entregues entrem entrou então envia
enviada enviadas enviado enviados enviamos enviando enviar enviaram envie envie-o envie-os envio envios enviou enviá-la enviá-las enviá-lo enviá-los envolva
envolvendo equipamento equipe equipes equivalente era eram eritreia erradas errado errados errar erro erros esboço escala escanear escanearam escanearem
escaneiam escaneie escolha escolha-o escolhas escolhe escolhem escolhendo escolher escolherem escolherá escolheu escolhida escolhidas escolhido escolhidos
escolho escolhê-lo esconde esconder escondido escondê-los escreva escreve escrevemos escrever escreveu escrevê-lo escrita escrito escritos escura escuro escuta
escutam escutar eslava espaço espaços específico espera esperam esperando esperar esperava espere esquece esquerda essa essas esse esses estar estarem estará
estas estava estavam este esteja estes estiver estiverem estou estrela estrutura estuda estudar estudarem estudo está estão etapa etapas etnia etíope eu
evangélica ex exata exceto exclui excluir exclusão excluída excluídas excluído exemplo exige exigir existe existem experimentar expira expirou explica explicar
explicação explicou explorar exportar exportação externo externos faixa fala falada faladas falado falados falam falando falantes falar fale falha falta faltam
faltando farão fase faturas favor faz fazem fazendo fazer fazerem faziam faça façam faço fecha fechado fechar feche-a feita feitas feito feitos fez fica ficam
ficar ficaram ficarem ficha fichas fico ficou fila filho filtrar filtro filtros fim final fique fiquem firmam fizemos fizer fizeram fluxo fluxos fogo foi fonte
for fora foram forem forma formas formato formulário fornalha foto fotos fraca fracas frase frases frente frequência fui funciona funcionam funcionando funcionar
funcionarem funcionava funcionou fundo função funções futuro fábrica fácil ganham gente gerada gerais geral geralmente gerencia gerenciar gestão gira girando
global globo glossário gostaria gosto gramatical grande gratuito grav grava gravada gravadas gravado gravador gravados gravam gravando gravar gravaram gravarem
gravação gravações grave gravei gravou gravá-la gravá-las gravá-lo grega grego grupo grupos gráfico guarda guardada guardadas guardado guardados guardam guardar
guarde guardou guardá-la guia guias gênero h haver havia hdy hebraica hebraico hifens história histórias histórico hoje hora horas houver há ideia ideias idioma
idiomas ignorar ignore ignorá-lo igreja igrejas iguais igual ilegal ilustradas imagem imagens imediatamente impedir importa importador importante importantes
importar importação impossível impressão imprima imprimir inativo inativos incentiva incentive inclui incluir incluiu incluída incluídas incluído incluídos
indica indo influenciou informado informal informação informações informe inglês inicia iniciada inicial iniciar iniciou instala instalado instalar instalação
instalações instale instalei instruções integridade inteira inteiro inteiros internet interrogação interrompe interruptor interruptores intimidação introdução
introduções invadir inverter início ir isso isto item itens janela jeito jeitos juntada juntando juntas junte junte-se junto juntos juntá-lo já key lacuna
lacunas lado lados laranja largo largura latina leem legenda legendas leia leia-o leitor leitores leitura lembra lembrar lembrete lenta lentamente lento ler
lerem letra letras leu leva levado levam levantá-lo levar leve leve-o levá-lo lhe liberar libere licença licenças lidas lidera lido lidos ligada ligado ligados
ligar ligarem ligação ligue limite limpa limpe linha linhas link links lista listada listagem listas livres livro livros lixeira lição lições locais local
localizar localização logo loja longa longe longo lugar lugares lá lê lê-lo lê-los líder líderes língua línguas m maior maioria mais mal mandaram mandarim mande
maneiras manhã mantenha manter manteve mantida mantido mantiveram mantém mantê-lo mantêm mapa mapas marca marcada marcadas marcado marcador marcados marcar
marcas marcação marco marcou marque mas materiais material me medida medir meio melhor membro membros memória menciona mencionam menores menos mensagem mensagens
mensal mente menu meses mesma mesmas mesmo mesmos meta metade meu meus microfone mim min minha minhas minuto minutos missões mistura modelo modelos modo moldou
momento momentos monta montar mostra mostradas mostrado mostrados mostram mostramos mostrando mostrar mostrarem mostre mostrou mostrá-los motivo motivos mova
move mover movida movê-la ms muda mudada mudadas mudam mudando mudança mudanças mudar mudaram mude mudei mudou mudá-la mudá-las mudá-lo mudá-los muita muitas
muito muitos mundo máquina máxima máximo mão método mês mídias móveis música músicas na nacionalidade nada naquele nas natural navegador necessária necessário
negado negrito negue nela nelas nele neles nem nenhum nenhuma nepalês nesse nesta nestas neste nestes ninguém no noite nome nomeou nomes normais normal
normalmente nos nossa nossas nosso nossos nota notar notas notificações notícias nova novamente novas novidade novidades novo novos nudez num numa numera
numerada numeradas numerado numerados numeram numeração numerações nunca nuvem nyibol-deng não níveis nível nós número números o obrigada obrigado obrigatória
obrigatórias observadores obter obtê-lo oculta ocultar oculto ocultá-lo ocupado ofensa ofensivo oferece oferecer oferecida oferecidas oferecido oferecidos
ofereçam oferta oficina oi oito olhada olhamos olhar olho olhou olá on-line onde online ontem opcional operações opção opções ordem ordenada organizada
organizadas organizado organizarem organizations organização organizações orientação orientações origem originais original ortodoxa ortodoxas os ou outra outras
outro outros ouve ouvem ouvi ouvi-la ouvi-lo ouvida ouvido ouvindo ouvinte ouvintes ouvir ouviram ouviu ouça ouça-os ouçam ouço padrão painel palavra
palavra-chave palavras palavras-chave para paradas parado param parar pararam parceiros pare pare-a parece parecer pareça parou parte partes participar
particulares partir parágrafo parágrafos passa passado passagem passagens passam passando passar passaram passe passeio passo passos passou passá-lo pasta pastas
pastor pausa pausar pausas país países pecado pedaço pedaços pede pedem pedida pedidas pedido pedidos pedindo pedir pediram pediu pela pelas pelo pelos pen pena
pendente pensar pequena pequenas pequeno perceber percebeu percorrem perde perdem perder perderam perdeu perdi perdido perfil pergunta perguntado perguntar
perguntaram perguntas pergunte perigoso permanece permissão permissões permita permite permitem permitida permitido permitir permitiu persona pertence pertencem
perto período períodos pesquisa pesquisar pesquise pessoa pessoalmente pessoas peça pintura pior pisin pixels planilha planilhas plano plural pode podem podemos
poder poderem poderia poderoso poderá poderão pois política ponto pontos por porque porquê posição possa possam posso possível poucas pouco poucos poupar povo
povos poço precisa precisam precisamos precisar precisarem precisará precise preciso preencha preenche preencher preencheu preenchida preenchidas preenchido
prejudicar prejudicial prepara preparado preparam preparando preparar preparação preparou presa presas preso pressionado prestar pretende preto primeira primeiro
primeiros principais principal privacidade privada problema problemas procura procurando procurar procure produz programa programador programas progresso projeto
projetos pronta prontas pronto prontos propaganda propósito protege protegida protegido protestante protestantes provar provisória provisórias provável prévia
própria próprias próprio próprios próxima próximas próximo próximos pts publica publicada publicadas publicado publicados publicam publicamente publicar
publicarem publicações publicou publicá-la publicá-las publicá-los publique puder pulada puladas pulado pular página páginas pé pôde pôr põe pública público
públicos quadro quais quaisquer qual qualquer quando quantas quanto quantos quase quatro que quebrar quebrou quem quer querem quero questionário quinze quiser
quão quê raciocínio rascunho rascunhos rastreamento razão real recalculada recarregue receba recebam recebe recebem recebendo receber receberam receberem
receberão recebeu recebidas recebidos recebo recebê-la recebê-lo recente recentemente recentes recomenda recomendada recomendadas recomendado recomendados
recomendar recomendação recomendações recomende recomeçou reconta reconto recurso recursos recusada recusadas recusado recusar recuse recusou recusá-la rede
redefini-lo redor refazer refazê-la refaça refere referência referências registra registrada registrado registrar registre registro registros regras rei reinicia
reiniciado reiniciar reinicie reinstalado reinstale relacionado relacionados relatório relatórios relação religião relógio relógios remova remove remover removeu
removida removidas removido removidos renomear renovado renovar renová-la repassar repete reporta representam reproduzir reserva reservados resolução resolver
resolvida respeito responda responde respondem respondemos responder responderam responderem respondeu respondida respondidas respondidos respondê-la responsável
resposta respostas restam restantes restaurada restaurá-la restaurá-lo resto restringir resultado resultados resumo reta retida retira retirada retirar retorno
retrotradutor retrotraduzi-la retrotraduzida retrotraduzir retrotradução reversa revisa revisada revisadas revisado revisando revisar revisarem revise revisem
reviso revisor revisores revisou revisão revisões revogue rio riscada risco risquinho ritmo rodapé roubado roxa roxo russa ruído rápida rápido s sabe sabedoria
sabemos sabendo saber saberem sai saiba saibam sair saiu salmo salmos salva salvar salvas salve salvo salvos salvou salvá-las saída se secreta segmento segredo
segue seguem segui-lo seguia seguiam seguida seguidores seguindo seguinte seguintes seguir segunda segundo segundos segura segurança seguro seguros sei seis seja
selecionadas selecione seleção selo sem semana semanas sempre sendo senha senhas senhor sentido sentidos senão separada separadamente separado separador ser
serem seria serve servem servidor servir servirem serviço serviços será serão sessão seta sete seu seus sexo sexual seção seções si sido siga sigam sigla
significa significado significam silêncio sim simples simplificado sinal sincroniza sincronizadas sincronizado sincronizando sincronizar sincronizarem
sincronização sino sistema site sites situação soa sob sobre solte som soma somam sombreada some somente somos sou souber sozinha sozinhas sozinho sozinhos sua
suas subir sublinhada sublinhadas substitui sudanês suficiente sugere sugerida sugeridas sugerido sugestão sumiram sumirem sumiu suspensa são só sós tabela
tablet tablets talvez tamanho também tanto tarde tarefas teclado teclas tela telas telefone telefones tem temos tempo tempos tenha tenho tenta tentando tentar
tentativa tentativas tente tentei tento tentou ter terceiro teria termina terminada terminado terminam terminar terminarem termine terminou terminá-la termo
termos terrorismo testado teste testou teve texto texto-fonte textos tinha tinham tipo tipos tira tirado tirados tirar tire tirou tirá-lo tirá-los tive tiver
tiverem toca tocada tocador tocam tocando tocar toco tocou toda todas todo todos token tokens toma tomada topo toque torna tornar tornaram torná-lo total
trabalha trabalhados trabalhando trabalhar trabalho trabalhos trabalhou tracejadas tracejado tradicional tradutor tradutora tradutores traduz traduzem traduzido
traduzidos traduzir tradução traduções traga transferida transferido transforma transmitindo trata tratam travando travou traz trazemos trazendo trazer trazida
trazê-la trazê-las trazê-lo trazê-los trecho trechos trinta troca trocadas trocando trocar trás três tudo têm título títulos um uma umas uns urgente usa usada
usado usam usando usar usarem use usem uso usou usá-la usá-lo usá-los v vai vale valem valores vamos vazado vazia vazio vazios veem veio veja vejam velho
velocidade vem venceu vencido venda vender vendo vendê-lo ver verdade verdadeira verde verde-azulado verdes verem verifica verificada verificadas verificado
verificador verificadores verificam verificar verificação verificações verificou verificá-la verificá-las verifique verifiquem vermelha vermelho versificação
versão versículo versículos versões verá vez vezes viajar vincula vinculada vinculadas vinculado vinculados vincular vincule vincule-o vinculá-la vinculá-lo
vindo viola violar violência vir vira viram virá visita visto visualizador visualizam visualizá-lo visão visíveis visível viu vivo vocabulário você vocês volta
voltar voltaram volte voltei voltou vos votos vou voz vá válida válido várias vários vão vê vê-la vê-las vê-lo vê-los vêm vídeo vídeos vínculo vínculos web xlsx
zip à àquele às área áudio áudios âmbar é ícone ó última últimas último últimos única único úteis
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['sw'] from regexp_split_to_table(btrim($w$
account acha achague action aelewe afadhali afanye afike aguse ahadi aidha aikoni aina aingie ajabu ajili ajiunge ajue akague akaomba akasema akaunti aki akiba
akifika akigawe akija akipokee akiripoti akisema akishaipata akisimulie akisubiri akiwa ako akuonyeshe akupe akuruhusu akusaidie akutafute alama aliacha
aliandika alichoandika alichoongeza alichosema alichotengeneza alichotumia alielewa alifungua aliikagua aliitengeneza aliitumia alijaribu alijiunga alika
alikagua alikifanya alikuruhusu alikutumia alilosikia alimaliza alimwomba aliomba aliombwa aliondoa alione aliongeza alioutengeneza alisikiliza alitoa alitumia
aliufanya aliutengeneza alivyoiandika alivyolisema aliweka aliye aliyebeba aliyeifanya aliyeitengeneza aliyeituma aliyekikagua aliyekirekodi aliyekishiriki
aliyekitengeneza aliyekituma aliyekualika aliyekuomba aliyekupa aliyekuruhusu aliyekuwa aliyelifanya aliyeomba aliyeombwa aliyepakia aliyerekodi aliyesikiliza
aliyetengeneza aliyetoka aliyetumia aliyeufanya aliyeutengeneza aliyevirekodi aliyevishiriki aliyewasha aliyeyajibu aliyezuiwa aliyohifadhi alizituma ama ambacho
ambako ambalo ambamo ambao ambapo ambavyo ambaye ambayo ambazo ameacha ameanza amebadilisha amefanya ameidhinisha ameingia amejiunga amekagua amekataa amekualika
amekuomba amemripoti amemwomba ameomba amepata amerekebisha amerekodi ameripoti ameripotiwa ameshajiunga ameshatumia amesikiliza amua ana anaamua anaandika
anaangalia anabadilisha anabaki anachagua anachofanya anachoona anachoongeza anachopata anafanya anafungua anagawa anagusa anahifadhi anaijua anairuhusu
anaishiriki anaisikia anajibu anajifunza anajiunga anakagua anakirekodi anakishiriki anakisikia anakusaidia anakusubiri analijibu analiona analo anao anaona
anaongoza anaonyesha anapakia anapaswa anapata anapenda anapoalikwa anapoingia anapokuomba anapopewa anaposoma anapousoma anapoweza anarekodi anaruhusiwa anasema
anasikiliza anasimulia anasoma anatafsiri anataka anatumia anaufanya anaufungua anauonyesha anavirekodi anavyoingiza anavyojiendesha anavyouona anaweza
anayeendesha anayefanya anayefuata anayehifadhi anayehitaji anayeichapisha anayeisoma anayejaza anayejiunga anayejua anayekagua anayekitumia anayekusaidia
anayemiliki anayenakili anayeomba anayeona anayeondolewa anayeongoza anayepatikana anayeruhusiwa anayesimamia anayetoa anayetumia anayeufanya anayeusoma
anayeweza anayoelewa anayoijua anazifanya andika angalau angalia angelazimika ankara anwani anza anzisha aone apate app arekebishe arekodi arifa asaidie asante
asikie asikilize asili asione asiye asubuhi ataanza atafanyia atafsiri ataiona ataipata atairekebisha ataisikia atajiunga atakachofanya atakaousoma atakayeliona
atakisikia atakuruhusu ataliona ataona atarekodi atatafsiri ataweza atayapata au aunganishe awaalike awali awamu awashe aweze aya baada baadaye baadhi babu
badala badiliko badilisha bado baki bali bandika barua basi bendera betri bibi bila bluu bonyeza bora buluu bure buruta bwana cha chache chagua chaguo chaja
chake chako chanzo chao chapa chapisha charis chati chekundu chenye chenyewe chetu cheza chini chochote chomeka chote chukua chumba daftari daima dakika
dashibodi data desimali dhambi dhana dhidi dini dirisha docx dokezo dondosha duara duka dukani dunia elekeza eleza endelea eneo faharasa faili fanya fanyika
faragha fika filamu flash folda fomu fuatilia fulani funga fungu fungua funguo fupi futa gani gawanya ghafla gumu gumzo gusa haambiwi habari hadharani hadi
hadithi hafifu haiangaziwi haicheza haichezi haiendi haifai haifanyi haifikiki haifungui haihesabiwi haihifadhi haihitaji haihitajiki haiingii haijaandaliwa
haijaanza haijachaguliwa haijachapishwa haijachomekwa haijafika haijafutwa haijajazwa haijajengwa haijajumuishwa haijakamilika haijamaliza haijaongezwa
haijapakia haijapakiwa haijasema haijatajwa haijatengenezwa haijathibitishwa haijatuma haijatumwa haijaunganishwa haijawa haijawahi haijawekwa haijulikani
haikaguliwi haikijui haiko haikubali haikucheza haikufanya haikufaulu haikufunguka haikufunguliwa haikuhifadhiwa haikujibu haikukamilika haikukipokea haikukubali
haikulingana haikuongeza haikupakia haikupakiwa haikupaswa haikupatikana haikupita haikupokea haikuruhusiwa haikuruhusu haikuthibitisha haikutumwa haikuwa
haikuweza haimo haina haiombi haionekani haionyeshi haionyeshwi haipakii haipati haipatikani haipendekezwi haipo hairekodi hairuhusu haishirikiwi haisikiki
haitamaliza haitauliza haitoi haitoshelezi haitumi haitumii haiwezekani haiwezi haiyahitaji haizitumii hajafika hajajibu hajakirekodi hajaruhusiwa hajavirekodi
haki hakifanyi hakifutwi hakihifadhiwi hakihitaji hakiingii hakijaanza hakijafanyika hakijafika hakijagawanywa hakijapakiwa hakijapatikana hakijarekodiwa
hakijatafsiriwa hakikisho hakikutumwa hakikuweza hakimiliki hakimo hakina hakipo hakirudi hakiruhusiwi hakishirikiwi hakistahili hakitaji hakitumiki hakiwezi
hakubadilishi hakujakamilika hakujasasishwa hakujaweza hakujibu hakukufanikiwa hakuna halafu hali halihusu halijaandikwa halijabadilishwa halijachapishwa
halijaitaja halijajibiwa halijasanidiwa halijatumwa halijui haliko halikukubaliwa halikukuongeza halikumaliza halikupatikana halikupita halikutumwa halikuweka
halikuweza halimo halina halioni halipo halisemi halisi halitumiki haliulizwi haliwezi hamna hana hapa hapana hapo haraka hasa hata hatari hatarini hati hatua
hatuwezi haubadiliki haufungui haufunguki hauhesabiwi hauhitajiki haujakamilika haujasomwa haujatumwa haujawa haujulikani hauko haukufunguka haukuisha haukutumwa
haukuwaka haukuweza haumo hauna haupatikani haupo hautakuingiza hauwezi havijachapishwa havijakamilika havijarekodiwa havina havionyeshi hawaathiriki
hawakukuongeza hawakuweza hawana hawapati hawatapata hawawezi hawezi haya hayabadiliki hayaendani hayajajibiwa hayajapakiwa hayako hayakulingana hayakupita
hayalingani hayamo hayapo hayazipati hayo hayohayo hayupo hazieleweki hazifai hazifanyi hazifutwi hazihesabu hazijaanza hazijachapishwa hazijafika hazijafutwa
hazijaipata hazijaisha hazijajazwa hazijajumuishwa hazijapakiwa hazijapatana hazijasawazishwa hazijawa hazijawashwa hazijumuishwi haziko hazikufika hazikufunguka
hazikulingana hazikupakia hazikupakiwa hazikuweza hazimo hazina hazionekani hazionyeshwi hazipangi hazipendekezwi hazipo hazisemi hazishiriki hazitoshi hazitumwi
haziwezi hdy herufi hicho hichohicho hifadhi hii hiki hili hilo historia hitilafu hivi hivyo hiyo hiyohiyo hizi hizo huacha huangalia huanza huanzia hubadilika
hubadilisha hubadilishana hubaki huchagua huchaguliwa huchapisha hucheza huchukua huduma huenda huendelea hufanya hufanyika huficha hufikia hufikiwa hufungua
hufunguka hufungwa hufutwa hugawanywaje huhamia huhesabiwa huhesabu huhifadhi huhifadhiwa huhitaji huiacha huichapisha huieleza huifuta huihifadhi huiondoa huipa
huirudisha huita huitumia huitwa huiweka huja hujaa hujaamua hujaanza hujacheza hujaifungua hujaiongeza hujajiunga hujakosa hujamruhusu hujibu hujipanga hujiunga
hukaa hukagua hukamilisha hukinakili hukirudisha hukitengeneza huko huku hukuandikia hukuchagua hukugusa hukumbuka hukuomba hukuruhusu hukutarajia huleta
hulihifadhi hulionyesha hulirudisha humjui humo humrudisha humtumia huo huona huondoa huonekana huongeza huonyesha huonyeshwa hupakiwa hupakuliwa hupanga
hupangwa hupata hupatikana hupendekezwa hupita hupitia hupotea hupoteza hurekebisha hurekodi hurudi hurudisha huruhusu husakinisha husasisha husasishwa husema
hushiriki hushughulikia husikiliza husimama husimamisha husoma husomwa husubiri hutambua hutengeneza hutuma hutumia hutupa huu huuliza huunakili huunganisha
huusoma huuweka huvikunja huviongeza huwa huwaka huwaruhusu huweka huwekwa huwezi huyaondoa huyarudisha huyo huyu huziacha huzirudisha iache iambie iandae ibada
ibatilishe ichague ichapishe idadi idhini idhinisha ielekeze iendelee ifanye ifanywe ifike igawanywe iguse ihusu iiongeze iipendekeze iishe iiweke ijayo ijibu
ijiunge ijue ikaachwa ikakataliwa ikamilike ikaomba ikasema ikiandikwa ikibadilika ikichukuliwa ikiendelea ikifika ikiharibika ikihitajika ikiibiwa ikijumuisha
ikikata ikikosa ikilinganisha ikilinganishwa ikionyesha ikipata ikipendekezwa ikipotea ikirudi ikisakinishwa ikishafika ikishaipakia ikishakuwa ikishaleta
ikishaongezwa ikisharekodiwa ikishasakinishwa ikishasemwa ikisimama ikisomwa ikitokea ikiuliza ikiwa ikiwaka iko ikusaidie ila ile ileile ili iliachwa iliangalia
ilianza ilibadilika ilichagua ilicho ilichoondoa ilichotengeneza ilichukuliwa ilifanyika ilifika ilifunguliwa ilihifadhiwa ilijaribiwa ilijaribu ilijibu ilikataa
ilikotoka ilikuja ilikuonyesha ilikuwa ilikuwemo ilimaliza ilimo ilimowekwa ilio iliongezwa ilionyesha ilipakia ilipakiwa ilipata ilipo ilipofanyika
ilipohifadhiwa ilipoishia ilipoongezwa iliporekodiwa ilipotea ilirekodi ilisafishwa ilisasishwa ilitengeneza ilitengenezwa ilitoka ilituma ilitumika ilivyo
ilivyoandikwa ilivyohifadhi ilivyokirekodi ilivyokuwa ilivyolitengeneza ilivyopewa ilivyorekodiwa ilivyosemwa iliweka iliyo iliyoambatishwa iliyoandaliwa
iliyoandikwa iliyobadilika iliyobaki iliyochaguliwa iliyochomekwa iliyofika iliyofunguka iliyofunguliwa iliyofungwa iliyohifadhiwa iliyojazwa iliyokamilika
iliyokamilishwa iliyokifuata iliyokolea iliyokwama iliyoletwa iliyomo iliyonyamaza iliyoongeza iliyoorodheshwa iliyopakia iliyopakiwa iliyopakuliwa iliyopata
iliyopigwa iliyopita iliyorekodiwa iliyosafishwa iliyosasishwa iliyosawazishwa iliyotangulia iliyotengenezwa iliyotengwa iliyotolewa iliyotuma iliyotumika
iliyotumwa iliyounganishwa iliyowashwa iliyowekwa iliyozimwa iliyozungushiwa ilizimika ilizochagua ilizokuwa imalize imara imeacha imeachwa imeandaliwa
imeandikwa imeanza imebadilika imebadilishwa imebaki imechaguliwa imechapishwa imechomekwa imefanyika imefanywa imefichwa imefika imefikia imefunguliwa imefungwa
imefutika imefutwa imeganda imehakikisha imehamia imeharibika imehesabiwa imehifadhi imehifadhiwa imeibeba imeikataa imeisha imeishiwa imejaa imejengewa
imejibiwa imekaguliwa imekamilika imekataa imekipokea imekosea imekukataa imekuomba imekwama imekwenda imeliunganisha imenyamaza imeomba imeombwa imeondolewa
imeongezwa imepakia imepakiwa imepakuliwa imepata imepatikana imepewa imepita imepotea imepoteza imerekebishwa imerekodiwa imerudi imerudishwa imerukwa
imesafishwa imesakinishwa imesasishwa imesemwa imeshawaruhusu imeshindwa imesimama imesimamishwa imesogezwa imesomwa imetenduliwa imetengenezwa imethibitisha
imethibitishwa imetoa imetoka imetoweka imetumiwa imetumwa imeunganishwa imewasha imewashwa imewekewa imewekwa imezima imezimwa imo ina inaacha inaandaa
inaandaliwa inaandika inaandikwa inaangalia inaanza inabadilika inabaki inabeba inachagua inachanganya inachapisha inacheza inachofanya inachoonyesha
inachotafsiri inachouliza inachukua inaeleza inaenda inaendana inaendelea inafaa inafanana inafanya inafanyika inafika inafuata inafunga inafungua inafunguka
inafungwa inafuta inaganda inageuka inahamia inahesabiwa inahesabu inahifadhi inahifadhiwa inahitaji inahusu inaiandaa inaifuata inaifungua inaihifadhi inaijua
inaikagua inaileta inaingia inaiondoa inaipanga inaipata inaipeleka inairudisha inaisha inaishia inaisikia inaisoma inaitumia inaitwaje inajaribu inajipakia
inajiunga inajua inajumuisha inakagua inakamilika inakaribia inakataa inakihitaji inakiita inakiitaje inakikagua inakili inakiondoa inakipata inakokwenda
inakuambia inakubalika inakuhamisha inakuhitaji inakuingiza inakuja inakuona inakusahau inakutambua inakwama inalenga inalingana inaliona inalisemaje inalisikia
inalofanyia inamaanisha inamaliza inamchagua inamtumia inamuomba inamuondolea inamwomba inao inaomba inaona inaondoka inaondolewa inaonekana inaongea inaongeza
inaonyesha inaonyeshwa inaorekodi inaorodhesha inaoutengeneza inaoutumia inaoweza inapakia inapakiwa inapakua inapaswa inapata inapatikana inapendekezwa inapewa
inapita inapitia inapoanzia inapocheza inapochomekwa inapofanyika inapofunguliwa inapohusika inapoishia inapokamilika inapokea inaporudi inaposhiriki inapotea
inapowezekana inapozungumzwa inarekodi inarekodiwa inarudi inaruhusu inasema inashikilia inashiriki inashirikiwa inashughulikia inasikia inasikika inasikiliza
inasimama inasoma inasubiri inatafsiri inatafuta inataja inataka inatengeneza inatengenezwa inatoa inatofautiana inatoka inatuma inatumia inatumika inatumwa
inauhifadhi inaukagua inauliza inaunganisha inauona inausikia inautumia inavyocheza inavyoendelea inavyofanya inavyogawa inavyogawanywa inavyohesabiwa
inavyohifadhiwa inavyoiita inavyoionyesha inavyoipa inavyoisema inavyojiita inavyojua inavyokaguliwa inavyokiita inavyokolea inavyokujua inavyokuwa
inavyoliandika inavyolieleza inavyoliita inavyolisema inavyoonekana inavyopanga inavyopangwa inavyopewa inavyosema inavyoshirikiwa inavyoweza inavyozidi inawaka
inawasilisha inaweka inawekwa inaweza inayarudisha inayo inayoanzia inayochaguliwa inayocheza inayoeleza inayofuata inayohifadhiwa inayohitaji inayohitajika
inayohusiana inayohusika inayoijua inayoipata inayojitegemea inayokitumia inayolingana inayomaliza inayoonekana inayoongezeka inayopendekezwa inayosoma
inayosubiri inayotengenezwa inayotolewa inayotumia inayotumiwa inayoweza inayowezekana inazihifadhi inazileta inazima inazitengeneza inazitumia inazo inazunguka
inazungumza ingawa ingefutwa ingia ingine intaneti iombe iondoe ione ionekane iongeze iongezwe ipakiwe ipakue ipewe ipi ipite ipo ipunguze irekodi iripoti
isakinishe isimamie isipokuwa isisakinishe isiwe isiyo isiyohusika isizidi isogeze itaacha itaandika itaandikwa itabadilika itabaki itaendelea itafanya itaficha
itafika itafungua itafunguka itafute itahesabiwa itaifungua itaipata itakagua itakaguliwa itakamilika itakapofika itakapokutana itakapowezekana itakavyoona
itakuja itakuwa italingana itamaliza itamkataa itaomba itaona itaonekana itaonyesha itapakiwa itapata itapokea itapotea itarekodi itasikia itasimamia itatafsiri
itatumwa itauliza itaweka itazungumza itelezeshe itengue itoshee itume itumie itumwe iunganishe iunganishwe iwapo iwe iweke iweze izifungue izimike jambo jamii
jana jaribio jaribu jaza je jedwali jekundu jibu jina jingine jinsi jinsia jioni jipya jiunge jukumu jumla juu k kabila kabisa kabla kadhaa kadi kadiri kagua
kaguzi kalamu kale kama kamera kamili kamusi kamwe kando kanisa kanisani kanuni karatasi karibu karibuni kasi kataa kati katika katikati kawaida kazi kebo kelele
kengele kesho key kiache kiasi kibadilike kibadilishwe kibali kibandike kibao kicheza kichujio kichupo kichwa kidogo kidole kidoti kiendelee kifaa kifanye
kifuatacho kifungu kifupi kigawanyi kigawanyishi kigawanywe kigumu kiidhinishwe kiinjili kiipate kijacho kijani kijiji kijivu kikaguliwe kikao kikasha kikatae
kikifutwa kikigawanywa kikimaliza kikionya kikipotea kikisema kikisharekodiwa kikiunganishwa kikiwa kiko kikokotoo kikomo kikumbusho kikundi kila kile kilekile
kilianzia kilicho kilichoandaliwa kilichoandikwa kilichobadilika kilichobaki kilichochapishwa kilichofaa kilichofanyika kilichofika kilichofutwa kilichoharibika
kilichohesabiwa kilichohifadhiwa kilichoirekodi kilichoitengeneza kilichokuhifadhia kilichokuwa kilichokuwepo kilichomo kilichoongezeka kilichoorodheshwa
kilichopakiwa kilichopangwa kilichopendekezwa kilichopo kilichopotea kilichorekodiwa kilichoripotiwa kilichosema kilichosemwa kilichoshirikiwa kilichosimama
kilichotangulia kilichotengenezwa kilichotokea kilichotolewa kilichotumika kilichotumwa kilichowekwa kilichoyarekodi kilichozitengeneza kiliiondoa kilikuwa
kilipakua kilipo kilipofikia kiliporekodiwa kilipowekwa kilitokea kilivyo kilivyokuwa kimapenzi kimeachwa kimeandikwa kimebadilika kimechaguliwa kimechapishwa
kimefanyika kimefichwa kimefika kimefikia kimefungwa kimefuta kimegawanywa kimeharibika kimehesabiwa kimehifadhiwa kimeibiwa kimeiongeza kimeisha kimekamilika
kimekwama kimemaliza kimenakiliwa kimeondolewa kimependekezwa kimepita kimepotea kimerekodiwa kimeripotiwa kimerudi kimesasishwa kimeshatumika kimesonga
kimetumika kimetumwa kimeundwa kimewekwa kimoja kimojawapo kimya kina kinaacha kinaangalia kinaanza kinaanzia kinabadilika kinabaki kinacheza kinachoandaliwa
kinachoandika kinachoandikwa kinachobadilika kinachochapishwa kinachocheza kinachoendelea kinachofaa kinachofika kinachofuata kinachofungua kinachofutwa
kinachohifadhi kinachohifadhiwa kinachohitaji kinachohusiana kinachohusika kinachohusu kinachoingia kinachoingizwa kinachoisubiri kinachoitumia kinachokaguliwa
kinachokifikia kinachokosekana kinachokusaidia kinachokusubiri kinacholingana kinachomhusu kinachonakiliwa kinachoondolewa kinachoongezwa kinachoonyeshwa
kinachopakua kinachopakuliwa kinachopaswa kinachopatikana kinachopendekezwa kinachopotea kinachorekebishwa kinachorekodiwa kinachosema kinachosemwa
kinachoshiriki kinachoshirikiwa kinachosubiri kinachotegemea kinachotokea kinachotolewa kinachotumia kinachotumika kinachotumwa kinachousubiri kinachovitumia
kinachowasaidia kinachoweza kinachozuia kinachukua kinaeleza kinaenda kinaendelea kinafanya kinafuata kinafunguka kinahamia kinahesabu kinahifadhi kinahifadhiwa
kinahitaji kinaingia kinakaa kinakaguliwa kinakamilika kinakiita kinakili kinakuhitaji kinakuja kinakuwa kinaletwa kinamaanisha kinamsubiri kinaonekana
kinaonyesha kinaonyeshwa kinapakia kinapakiwa kinapakuliwa kinapata kinapitia kinapoanzia kinapobadilika kinapocheza kinapohitaji kinapokuwa kinaporekodiwa
kinarekodi kinarudi kinasa kinasahau kinasasisha kinasasishwa kinasema kinashirikiwa kinasikia kinasomwa kinasubiri kinatoka kinatumwa kinaupata kinavunja
kinavyoendelea kinavyogawanywa kinavyoonyeshwa kinavyopangwa kinavyopokea kinavyosema kinavyosonga kinavyoviita kinavyoweza kinawafikia kinawafuata kinawekwa
kinaweza kinayo kinayotumia kingesaidia kingine kingo kinyume kiolezo kiondoe kionekane kiongozi kipande kipengele kipewe kipi kipimo kipindi kipokee kipya
kisaidizi kisanduku kiseme kisha kishikio kisichofaa kisichohusiana kisima kisipokuwa kisogeze kisoma kisomaji kisome kitaacha kitabaki kitabu kitachukua
kitagawanywa kitahitaji kitaipakia kitaisaidia kitakachobadilika kitakachofanya kitakachofutwa kitakachoondoka kitakavyogawanywa kitakuja kitambulisho
kitapakuliwa kitawasaidia kitenganishi kitoe kitu kitufe kiungo kivinjari kivuli kiwashwe kiwe kiweke kiwekee kizima kizuizi kizuri kompyuta kona kosa kote
kuacha kuachwa kualika kuamini kuaminika kuamua kuandaa kuandika kuangalia kuangaliwa kuanza kuanzia kubadili kubadilika kubadilisha kubadilishwa kubaki kubali
kubandika kubeba kubonyeza kubwa kuchagua kuchaguliwa kuchajiwa kuchapisha kuchapishwa kucheza kuchezwa kuchora kuchuja kuchukua kuchunguza kudhuru kudumu
kuendelea kufanya kufanyia kufanyika kufanyiwa kufanywa kuficha kufika kufikia kufikishwa kufikiwa kufuata kufuatilia kufuatwa kufuli kufunga kufungua kufunguka
kufunguliwa kufunika kufuta kufutwa kugawa kugawanya kugawanywa kugeuza kugusa kuhakiki kuhakikisha kuhamia kuhamisha kuhamishwa kuhariri kuhesabiwa kuhifadhi
kuhifadhiwa kuhimiza kuhusu kuiacha kuiambia kuiamini kuiandika kuibadilisha kuichagua kuichapisha kuidhinishwa kuifanya kuifanyia kuifuata kuifunga kuifungua
kuifuta kuigawa kuihariri kuihifadhi kuihusu kuikagua kuileta kuilinganisha kuimaliza kuinakili kuingia kuingiza kuiona kuiongeza kuionyesha kuipa kuipakua
kuipata kuipendekeza kuipitisha kuirejesha kuirekodi kuiripoti kuirudia kuirudisha kuiruhusu kuisafisha kuisasisha kuisema kuisha kuishia kuishiriki kuisikia
kuisikiliza kuisogeza kuisoma kuitafsiri kuitafuta kuitazama kuitengeneza kuitoa kuituma kuitumia kuiunganisha kuiuza kuiwasha kuiweka kuiwekea kuizima kuja
kujaa kujali kujaribu kujaza kujibiwa kujibu kujidhuru kujifunza kujifunzia kujiripoti kujitengenezea kujiunga kujizuia kujua kujumlisha kujumuisha kukaa kukagua
kukaguliwa kukamilika kukamilisha kukata kukataa kukiacha kukiandika kukibadilisha kukichagua kukielekeza kukifanya kukificha kukifuata kukifungua kukifuta
kukigawa kukihariri kukiinua kukikagua kukileta kukimaliza kukinakili kukiona kukiongeza kukionyesha kukipa kukipakua kukipata kukipima kukipokea kukirekodi
kukishindikana kukishiriki kukisia kukisikia kukisikiliza kukitafuta kukitumia kukiwa kukolea kukosa kukosea kukua kukubali kukufanya kukuingiza kukumbuka
kukuonyesha kukupa kukuruhusu kukusaidia kukusanya kukusikia kukutaja kukutumia kukuuliza kukuweka kukuza kukwama kuleta kulia kulibadilisha kulichukua
kulifanyika kulificha kulifungua kulihariri kulijibu kulikagua kuliko kulingana kulinganisha kuliondoa kuliongeza kulipata kulirejesha kuliruka kulisema
kulisikia kulisimama kulitenganisha kulitoa kulituma kulitumia kuliunganisha kuliweka kumaliza kumbukumbu kumeanza kumekamilika kumesimama kumetumika kumi kumpa
kumripoti kumruhusu kumsaidia kumsubiri kumtaja kumuomba kumwalika kumweka kumwomba kumwondoa kumzuia kuna kunabadilisha kunabaki kunachukua kunaendelea
kunafuata kunafungua kunahamia kunahitaji kunahusika kunaifanya kunaileta kunaipa kunakaribia kunakili kunaleta kunamaanisha kunaomba kunasimama kunasimamisha
kunatengeneza kunaweka kundi kuokoa kuomba kuombwa kuona kuondoa kuondoka kuondolewa kuonekana kuongea kuongeza kuongoza kuonyesha kuonyeshwa kupakia kupakiwa
kupakua kupakuliwa kupanda kupanga kupangwa kupata kupeleka kupendekeza kupiga kupima kupita kupitia kupitisha kupokea kupunguza kura kurasa kurejeshwa
kurekebisha kurekebishwa kurekodi kurekodiwa kuripoti kurudi kurudia kuruhusiwa kuruhusu kuruka kurukwa kusafiri kusahihisha kusaidia kusakinisha kusasisha
kusasishwa kusawazisha kusema kusemwa kushambulia kushiriki kushirikiwa kushoto kushughulikia kushughulikiwa kushuka kusikia kusikika kusikiliza kusikilizia
kusikilizwa kusimama kusimamia kusimamisha kusimamishwa kusimulia kusitisha kusiwe kusogea kusogeza kusogezwa kusoma kusomwa kusonga kusubiri kusudi kutafsiri
kutafuta kutakapokuwa kutasubiri kutazama kutenda kutendua kutenduliwa kutengeneza kutengenezwa kutenguliwa kuthibitisha kutisha kutoa kutoka kutokana kutokea
kutosha kutuambia kutuma kutumia kutumika kutumwa kutupa kuu kuubadilisha kuuchagua kuuchapisha kuufanya kuufuata kuuhariri kuuhifadhi kuujaribu kuuliza
kuunakili kuunda kuunganisha kuunganishwa kuuomba kuuona kuuonyesha kuupangilia kuupuuza kuurekebisha kuusema kuushiriki kuusikiliza kuusogeza kuutumia kuuza
kuvicheza kuvifanyia kuvifuta kuvigawa kuvunja kuwa kuwaalika kuwafanya kuwaomba kuwaondoa kuwapa kuwarudisha kuwaruhusu kuwasaidia kuwasha kuwashwa kuwasiliana
kuwasilisha kuwataja kuwatumia kuwaweka kuwazuia kuweka kuwekwa kuwepo kuweza kuwezesha kuyabadilisha kuyachapisha kuyafuata kuyakagua kuyaleta kuyaondoa
kuyapata kuyarekodi kuyasema kuyatoa kuyatumia kuzibadilisha kuzichapisha kuzificha kuzihariri kuziingiza kuzikagua kuzima kuzimwa kuzingatia kuziona kuzionyesha
kuzipa kuzipakua kuzirudisha kuzitofautisha kuzituma kuzuia kuzunguka kuzungumza kwa kwake kwako kwamba kwangu kwani kwanza kwao kwayo kweli kwenda kwenu kwenye
kwetu kwingine la labda lahajedwali laini lake lakini lako langu lao lazima lengo lenye lenyewe leo leseni leta letu liandike liandikie libadilishe lifunge
liguse lijibu likamilike likikuruhusu likishachapishwa likishakuwa likisimamie likiwa liko likuruhusu lile lilelile liliachwa liliathiri lilichapishwa lilichezwa
lilifanywa lililitengeneza lililitumia lililo lililochaguliwa lililochapishwa lililochezwa lililoidhinishwa lililojibiwa lililokamilika lililokatwa
lililopatikana lililopigiwa lililopita lililorekodiwa lililosemwa lililosikilizwa lililotangulia lililothibitishwa lililounganishwa lililowekwa lilimo
liliondolewa liliongeza lilipo lilipoanzia lilirekodiwa lilivyo lilivyoandikwa lilivyokuwa lilo limeachwa limeandikwa limebadilika limebadilishwa limebaki
limechapishwa limefungwa limefuta limefutwa limehifadhiwa limeidhinishwa limeisha limejibiwa limekaguliwa limekamilika limekataliwa limelitumia limenakiliwa
limeondolewa limeongezwa limeongoza limepangwa limerejeshwa limerekodiwa limeripotiwa limeshamalizwa limetenganishwa limetengenezwa limetoka limetokea limeundwa
limeunganishwa limewasha limewasilishwa limewekwa limezima lina linaamua linaandikwa linaanza linaanzia linaanzisha linabaki linachagua linachapisha linachobaki
linachopendekeza linachukua linaenda linaendelea linaendesha linafaa linafuata linafunguka linahifadhi linahifadhiwa linahitaji linahitajika linahusika linahusu
linaingia linajazwa linajibu linakifuata linakihitaji linakuja linaloambatana linalobadilika linaloeleza linalofaa linalofanya linalofuata linalohitajika
linaloifuata linaloiweka linalolingana linaloondoka linalopaswa linalopata linaloshiriki linalotengenezwa linalotolewa linalotumia linalotumika linalowezekana
linalozikusanya linalozunguka linamaanisha linamruhusu linaona linaonekana linaonyesha linaonyeshwa linapakia linapaswa linapatikana linapendekeza linapoanzia
linapohusika linapomaanisha linapotokea linapotumika linarekodiwa linaruhusiwa linaruhusu linashiriki linasubiri linatafsiriwa linatafuta linataja linatumia
linatumika linaujua linavyogawa linavyoruhusu linavyosema linavyosemwa linavyovigawa linawaruhusu linawasilisha linawekewa linaweza linazipata linazipendekeza
lingekusaidiaje lingine lini liondoe lipe lipendekeze lipi lipo lirekodiwe lisikilize lisikufungie lisilo lisilojulikana litaanza litaenda litakalofika
litakapokuja litakuwa litaonekana litatumwa litauliza litawasilishwa liunganishe livipate liwe liweze lolote lote lugha m maalum maana maandalizi maandiko
maandishi mabadiliko mabaya machache machaguo madhara madogo madokezo maelekezo maelezo maendeleo mafungu mafupi mahali maikrofoni maisha majadiliano majaribio
majibu majina majukumu makala makini makosa maktaba makundi makusanyo makusudi mali maliza mambo mamlaka maneno mangapi manjano manne maombi maoni mapema
mapendekezo mapengo mapya mara marefu marejeo marekebisho masasisho mashambulizi masharti mashine mashirika masomo maswali matangazo matatizo matatu matokeo
matoleo matumizi matusi maudhui mawazo mawili mawimbi mazingira mazungumzo mbali mbaya mbele mbeleni mbili mbinu mchakato mchana mchapishaji mchoro mchungaji
mdogo mengi mengine menyu mf mfano mfuatano mfululizo mfupi mhusika miaka mialiko miezi migawanyo mimi mingi mingine miongozo mipangilio mipya misimbo mistari
mitatu mitiririko miwili mjadili mjadiliane mkaguzi mkarobu mkikutana mkishasasishwa mkiwa mkono mkutano mkuu mlalo mmiliki mmoja mnamo mno moja mojawapo mpaka
mpana mpangilio mpango mpe mpitie mpotevu mpya mradi mratibu mrefu mripoti mruhusu ms msaada msaidizi msamiati mshale mshauri msikilizaji msimamizi msimbo msingi
mstari mstatili mtaalamu mtafsiri mtakaposasishwa mtandao mtandaoni mtazamaji mtazamo mtiririko mto mtoto mtu mtumiaji mtupu muda muhimu muhtasari muktadha
muombe muulize muundo muunganisho mwa mwaka mwaka-mwezi-siku mwaliko mwanachama mwanzo mwanzoni mwelekeo mwendelezo mwenye mwenyewe mwenzake mwenzako mwezi
mwingine mwisho mwishoni mwombe mwonekano mwongozo mwonyeshe mzima mzuie mzuri na nacho nafasi nakala nakili nalo namba nambari nami namna nane nani nao naomba
naona napata nashindwa nasikia nataka navyo nawe naweza naye nayo nazo nchi ndani ndefu ndicho ndilo ndio ndivyo ndiye ndiyo ndizo ndogo neno nenosiri ngapi
ngazi ngono ngumu ni niaba nikibonyeza nikijaribu nilifungua nilijaribu nilikuwa nilipofungua nilipojaribu nilirekodi nimefanya nimefungua nimefuta nimejaribu
nimepakua nimepoteza nimerekodi nimeshindwa nimetuma nina ninafanya ninajaribu ninapenda ninapobonyeza ninapofungua ninaposikiliza ninashindwa ninaweza
ninayoweza ninazozijua nini nitakirekodi njano nje njia njiani nne nukta nusu nyakati nyanjani nyekundu nyenzo nyepesi nyeupe nyeusi nyibol-deng nyimbo nyingi
nyingine nyuma nyumbani nzima nzito nzuri omba ombi ona ondoa ongeza onyesha onyo organizations orodha pa pake pakia pakua pale pamoja panapofaa panapoweza pande
papo pasipo patupu pazuri peke pekee pembeni pendekeza pendekezo pengine pengo pepe pia picha pikseli pili pipa polepole popote programu pumzika pungufu puuza
rafiki rahisi ramani rangi rasimu rasmi redio refu rejea rejeshi rekebisha rekodi ripoti rudi rudisha ruhusa saa sababu safari safi safu safuwima sahihi sambamba
sampuli sana sasa sasisha sasisho sauti sawa sawazisha sehemu sekunde sema sentensi sera seti seva sheria shida shirika shiriki shughuli shukrani shule si
sielewi sijui sikiliza siku sikupata sikusikia sikuweza simamisha simu sio sioni sipati siri sisikii sita sitisha sivyo siwezi skrini soma somo sote subiri sura
swali swichi t taarifa tabia tafadhali tafsiri tafuta tahadhari taja takriban takwimu tangu tano tanuru tarakimu tarehe tatizo tatu tayari telezesha tena
tengeneza thamani thelathini tiki timu toa tofauti toka tokeni toleo tovuti tu tuangalie tukibadilishe tulichotuma tuma tumefanya tumia tunaandika tunaangalia
tunafuta tunakiripoti tunakupa tunakutumia tunaleta tunaomba tunapojibu tunashindwa tunataka tunatumia tunaweza tupu tusaidieni tutaongeza tutengeneze twende
uache uadilifu ualike uaminike uamue uamuzi uandaaji uandae uandike uangalie uanze uanzie uanzishe ubadilishe ubora uchague uchapishe uchezaji uchi uchore
uchunguzi uelezewe uende uendelee uendeshaji ufafanuzi ufanye ufanyike ufanywe ufikiaji ufuate ufuatiliaji ufungue ufunguo ufupi ugaidi uguse uhakika uhamie
uhifadhi uibadilishe uibandike uichague uichapishe uielekeze uifungue uiguse uihifadhi uijaze uimalize uinakili uingie uingizaji uiongeze uipakie uipate uipatie
uipe uipendekeze uirekodi uiseme uishiriki uishughulikie uisikilize uisome uitume uiunganishe uiwashe uiweke uizime ujao ujaribu ujiunge ujue ujumbe ukachagua
ukague ukaguzi ukamilike ukatae ukiacha ukiandike ukiangalie ukibadilishe ukichagua ukichapishe ukidhani ukifanya ukifika ukifunga ukifungue ukifuta ukigusa
ukiigusa ukiisha ukiitazama ukikamilika ukikatika ukilinganisha ukimaliza ukimtaja ukimya ukinakili ukiondoka ukipatikana ukipenda ukipitie ukipumzika ukirekodi
ukirudi ukirudishe ukishaisema ukishamaliza ukishasomwa ukishaunganishwa ukishiriki ukisikilize ukisimamie ukisome ukitaje ukitajwa ukiuandika ukiunganishwa
ukiwa ukizipa uko ukubali ukubwa ukurasa ule ulemavu uletaji uliacha uliandike uliandikie ulianzisha ulibadilishe ulichagua ulichoandaa ulichoandika
ulichobadilisha ulichochagua ulichochapisha ulichoelewa ulichogundua ulichohifadhi ulichojumuisha ulichokuwa ulichokwisha ulichoondoa ulichoruhusiwa ulichosema
ulichotengeneza ulichotumia ulichoweka uliguse uliisha uliitumia ulijibu ulijiunga ulikague ulikatika ulikotoka ulikuwa ulilioandika ulilloandika ulilo
ulilochagua ulilokuwa ulilotoka uliloweka ulimruhusu ulimsaidia ulinganishe ulio ulioandika uliochaguliwa uliofanyika uliofanywa uliofunguliwa uliofungwa
uliokatika uliokuja uliokuwa uliokwisha uliombe uliombwa uliondoe uliondoka uliongeze ulionyooka ulioombwa uliopo uliorekodiwa uliosasishwa uliosemwa
uliotangulia uliotengenezwa uliotulia uliotumika ulioufanya uliowazuia ulipo ulipofikia ulipoihifadhi ulipoishia ulipokuwa ulirekebishe ulisikie ulisimama
ulisome ulitarajia ulitengenezwa ulitume ulitumiwa uliunganishe ulivyochagua ulivyofanyia ulivyofungua ulivyogusa ulivyohifadhi ulivyoiandika ulivyoishia
ulivyoliandika ulivyoomba ulivyoombwa ulivyovifanyia uliwekwa uliyo uliyoandika uliyochagua uliyochapisha uliyohifadhi uliyoiomba uliyoiona uliyoipata uliyoitaja
uliyokuwa uliyopo uliyotengeneza uliyotumia ulizo ulizochagua ulizochapisha ulizogusa ulizotengeneza ulizoziona umalize umalizike umbali umbo umechagua
umechaguliwa umechapishwa umefika umefunguliwa umehifadhiwa umeifanyia umeingia umeisha umejiunga umekamilika umekatika umemaliza umemzuia umeombwa umeondoka
umerekodiwa umeripotiwa umerudi umerukwa umeshughulikia umesoma umesomwa umetoka umetumika umetumwa umeunganishwa umevifanyia umma umri umruhusu umuhimu umweke
umwombe umwondoe una unaamua unaanza unabadilisha unabaki unachagua unachoandika unachochagua unachofanya unachohitaji unachohusu unachokubali unachoongeza
unachorekodi unachoruhusiwa unachosema unachosikiliza unachotengeneza unachotuma unachotumia unachoweza unachukua unaendelea unafaa unafanya unafanyia unafanyika
unafikiri unafuata unafungua unafunguliwa unahifadhi unahifadhiwa unahitaji unahusu unaidhinisha unaikagua unaingia unaipa unaisha unaiweka unajiunga unakagua
unakili unakimaliza unakisikiliza unakitoa unakozihifadhi unakubali unakufungulia unakuja unakupitisha unakuwa unalichukua unalingana unaloandika unalochapisha
unaloingia unalotengeneza unalotumia unamaanisha unampa unamtaja unaocheza unaofuata unaofungua unaogawa unaogeuza unaohitaji unaoishia unaokisikiliza unaona
unaonekana unaongeza unaongoza unaonyesha unaoonyesha unaoonyeshwa unaoorodhesha unaopata unaopendekezwa unaotengenezwa unaotumika unaouchagua unaoujenga
unaowaalika unaoweza unaozisoma unapakia unapakua unapanga unapaswa unapata unapendekeza unapochagua unapochapisha unapoendelea unapofanya unapogusa unapohusika
unapohusu unapokagua unapoomba unaporekodi unaporudi unaposasishwa unaposawazisha unapotarajia unapotea unapowaalika unapoweza unarekodi unasema unashiriki
unasikiliza unasubiri unatazama unatengeneza unatoa unatoka unatosha unatumia unaujua unavyo unavyoandaa unavyoandika unavyoangalia unavyoanza unavyoanzisha
unavyobadilisha unavyochagua unavyoendelea unavyofanya unavyofanyia unavyofuata unavyogawanya unavyohitaji unavyoingia unavyoiona unavyoipa unavyojibu
unavyojifunza unavyojiunga unavyomaliza unavyomruhusu unavyomuomba unavyoona unavyoongeza unavyopangilia unavyopatia unavyorekodi unavyoshiriki unavyosikiliza
unavyosogeza unavyotaka unavyotendua unavyotengeneza unavyotumia unavyotunza unavyovipanga unavyoweka unavyoweza unavyozidi unawajibika unawaona unawasha unaweza
unayafikia unayeacha unayemwandaa unayeona unayeweza unayo unayoacha unayochagua unayofanya unayofanyia unayoibadilisha unayoingia unayopaswa unayoruhusiwa
unayosogeza unayotumia unayounganisha unayoweka unayoweza unazikagua unazochagua unazofanya unazohitaji unazojumuisha unazoomba unazoongeza unazoweza unazoziacha
unazozijua undani unganisha ungelazimika ungetengeneza unirehemu uombe uone uonekane uonevu uongee uongeze upakiaji upakie upakuaji upana upande upate upau
upendavyo upendekeze upi upite upo upumzike upya urahisi uraia urefu urekodi urudi urudie uruhusu uruke usalama usasishe useme ushikilie usiandike usichague
usifanyike usiifungue usikie usikilize usiku usimamie usimulizi usiozidi usisakinishe usishiriki usome usomwe utaambiwa utaanza utabaki utaenda utafanya
utafutaji utafute utagusa utahitaji utaingia utajiunga utakalobaki utakaloingia utakaoisikiliza utakapoingia utakapokuwa utakapotoka utakapounganishwa
utakapozipata utakayemwomba utakayopata utakayorekodi utamaduni utambulisho utampa utangulizi utaonekana utaratibu utasimamia utaweza utengeneze uthibitishaji
uthibitishe uthibitisho utume uufanye uungaji uuombe uupe uusimamishe uusome uuweke uvifanyie uwakaribishe uwaonyeshe uwashe uwazi uwe uweke uweze uwezo
uyaandike uyabadilishe uyachapishe uyasikilize uyasome uyaunganishe uzibadilishe uzihifadhi uzione uzipakie uzuiaji uzungumze vema vibaya vichache vichujio
vichwa video vidole vifaa vifungu vigumu vikiongeza vikishirikiwa viko vile vilevile vilifunguliwa vilikuwa vilipo vilivyo vilivyoandikwa vilivyobaki
vilivyogawanywa vilivyoguswa vilivyoharibika vilivyohifadhiwa vilivyokamilika vilivyokolea vilivyokuwa vilivyomo vilivyorekodiwa vilivyosonga vilivyotengenezwa
vilivyowashwa vilivyowekwa vilivyozirekodi vilizo vimeachwa vimechapishwa vimefichwa vimefika vimejumuishwa vimekamilika vimeongezwa vimepakiwa vimepita
vimerekodiwa vimetafsiriwa vimeunganishwa vimezimwa vina vinabaki vinaenda vinaendana vinaendelea vinafanya vinafanyika vinahitaji vinaiacha vinakaguliwa
vinaonyesha vinapakuliwa vinapoanza vinapoanzia vinasawazisha vinashirikiwa vinasubiri vinavyoendana vinavyofaa vinavyofika vinavyogawanywa vinavyoitwa
vinavyokaguliwa vinavyokipata vinavyokuja vinavyolingana vinavyomsubiri vinavyoonyesha vinavyopakuliwa vinavyopiga vinavyorekodiwa vinavyosubiri vinavyotumwa
vinavyowezekana vinaziacha vinazo vingapi vingi vingine violezo viongozi vipakue vipakuliwa vipande vipau vipe vipengele vipi vipya visaidizi visanduku visikwame
visivyo visivyopakuliwa visivyorekodiwa vistari vitaacha vitabu vitakaposawazisha vitaonekana vitapakiwa vitaupata vitazipakia vitisho vitu vitufe viungo vivyo
viwili vizima vizuizi vizuri vurugu vya vyake vyako vyao vyenye vyenyewe vyote vyumba wa waalike wachague wafuasi wafuate waingie wajiunge wajue wakague wakaguzi
wakala wakati wake wakikutaja wakipate wakipokee wakishaingia wakishamaliza wako wakuonyeshe wakuruhusu wakutaje wala walicho walichoelewa walichofanya
walichojibu walichosema walichosikia walichotengeneza walichouliza walijibu walikubali walikutumia walilosikia walilosikiliza walio waliomba walione
waliosikiliza waliotengeneza walioyafanya waliozuiwa walisikiliza wamechaguliwa wameielewa wamepotea wamezidi wanaanza wanabadilisha wanabaki wanachama
wanachokagua wanachokiona wanachopaswa wanachopewa wanachorekodi wanachoruhusiwa wanachotafsiri wanachotengeneza wanachoweza wanagawa wanaielewa wanaiona
wanaiongea wanaipata wanaisikia wanaitumia wanajibu wanakagua wanakiona wanakitengeneza wanalijibu wanaliona wanalochapisha wanaoandaa wanaochagua wanaofanya
wanaokagua wanaona wanaoomba wanaoshiriki wanaosimamia wanaoufanya wanaoufungua wanaoweza wanaoyavunja wanapaswa wanapata wanapochapisha wanapopakua wanaporekodi
wanapoyachapisha wanarekodi wanaruhusiwa wanasema wanashindwa wanashiriki wanasikia wanasoma wanasubiri wanataka wanatoa wanatumia wanaulizwa wanavyoiona
wanavyojibu wanavyoliona wanavyolisema wanavyoyachapisha wanaweza wanayaona wanayojibu wanayopaswa wanayopewa wanayosaidia wanayotafsiri wanayoweza wanaziona
wanazoelewa wanazosoma wanazozielewa wanazoziona wangapi wangu wao waonyeshe wapi warsha waseme washauri washirika wasiandae wasikilizaji wasimamizi wasiosoma
wasomaji wasome watafsiri wataiona wataisikia watajibu watakachofanya watakaoufanya watakayofanyia watakayoitumia watakayotafsiri watakuwa wataliona wataona
watapata watarekodi watasikia watazamaji watazishughulikia watesi watu watumie waufuate waungaji wausome wavuti waweze wawili wazee wazi wazungumzaji weka wengi
wengine wenye wenyeji wenyewe wenzake wenzako wenzao wetu wewe wiki wilaya wima wimbo wingi wingu wote wowote xlsx ya yaandike yabaki yahariri yajibu yake yakiwa
yako yale yaleyale yaliachwa yalibadilika yaliongezeka yalipo yalipowekwa yalitolewa yalivyoanza yalivyobadilishwa yalivyokuwa yaliyo yaliyoachwa yaliyochaguliwa
yaliyochapishwa yaliyoelezwa yaliyohifadhiwa yaliyojengewa yaliyojibiwa yaliyokuja yaliyoongezwa yaliyoorodhesha yaliyoorodheshwa yaliyopigiwa yaliyopo
yaliyopokelewa yaliyorekodiwa yaliyoshughulikiwa yaliyotengenezwa yaliyotolewa yaliyotumwa yaliyounganishwa yamebaki yamehifadhiwa yamejibiwa yamekataliwa
yameombwa yamependekezwa yametumwa yameunganishwa yamewasilishwa yamewekwa yamezimwa yana yanaandaa yanaanza yanaanzia yanabaki yanachapishwa yanaeleza yanaenda
yanaendelea yanaendeleaje yanafaa yanafika yanafuata yanafunguka yanahifadhiwa yanahitaji yanahusu yanakionyesha yanakusubiri yanaliweka yanaondolewa yanaonekana
yanaonyesha yanaonyeshwa yanapakiwa yanapata yanapatikana yanapendekezwa yanapoanza yanapoanzia yanapoorodhesha yanapotea yanasema yanashiriki yanasubiri
yanataja yanatambua yanatoka yanatolewa yanatumia yanautofautisha yanavyogawanywa yanavyokuja yanavyoonekana yanavyoungana yanaweza yanayoanza yanayobadilika
yanayobaki yanayofuata yanayohimiza yanayohitaji yanayoitofautisha yanayokibeba yanayokuhusu yanayoonyeshwa yanayopatikana yanayoshiriki yanayosubiri
yanayotofautiana yanayotolewa yanayovunja yanayoweza yanayoyafuata yangu yao yaonekane yapi yapo yasiyo yasiyobadilika yasiyokubaliwa yatabadilika yataenda
yatakuwa yataonekana yataonyesha yatapakiwa yatasaidia yatawasilishwa yaweke yenye yenyewe yetu yeye yeyote yote yoyote yuko yupo za zaburi zaidi zake zako
zamani zambarau zamu zana zangu zao zenye zenyewe zetu zibadilike zifanye zifanyike zifungue zikiandaliwa zikifanana zikihesabiwa zikiunganishwa zikiwa ziko zile
zilezile zilicho zilifanya zilifika zilikuwa zilingane zilipata zilipo zilirekodi zilisafishwa zilisema zilisimama zilitengenezwa zilituma zilivyo zilizirekodi
zilizo zilizoandikwa zilizobadilishwa zilizobaki zilizochaguliwa zilizochukua zilizofanywa zilizofika zilizokamilika zilizokifuata zilizokuwa zilizopakiwa
zilizopangwa zilizopatikana zilizopita zilizopitwa zilizopo zilizopokelewa zilizorekodi zilizorekodiwa zilizosafishwa zilizotangulia zilizotengenezwa zilizotumwa
zilizowekewa zima zimeachwa zimebadilishwa zimebaki zimechaguliwa zimechapishwa zimefanywa zimefika zimefikiwa zimehesabiwa zimehifadhiwa zimejibiwa zimekamilika
zimekuwa zimekwama zimeondolewa zimeongezwa zimepakia zimepakiwa zimepatikana zimepewa zimepita zimepotea zimerekodiwa zimerudi zimesafishwa zimesahihishwa
zimesemwa zimeshachaguliwa zimeshirikiwa zimesitishwa zimetengenezwa zimetolewa zimewashwa zimewekewa zimewekwa zimezimwa zimo zina zinaacha zinaandaliwa
zinaanza zinabaki zinachezwa zinafaa zinafuata zinafunguka zinahamia zinahamishwa zinahitaji zinahusu zinaikagua zinaipa zinajiunga zinajumlishwa zinakaguliwa
zinakiitaje zinakokwenda zinakuja zinakuwa zinalotumia zinaonekana zinaongezwa zinaonyesha zinaonyeshwa zinapakuliwa zinapangika zinapata zinapendekezwa
zinapoanza zinapokuhitaji zinapokutana zinapotea zinapounganishwa zinapoweza zinarekodi zinasubiri zinatofautiana zinatoka zinatulia zinatumia zinaunganisha
zinausubiri zinavyoendelea zinavyofanya zinavyogawanywa zinavyokaguliwa zinavyokuwa zinavyolisema zinavyolitumia zinavyoonekana zinavyoongezeka zinavyotengenezwa
zinawawezesha zinawekwa zinaweza zinazitaja zinazoenda zinazofanana zinazofuata zinazohusiana zinazoitumia zinazoizunguka zinazokifuata zinazokitumia
zinazokosekana zinazolingana zinazopakia zinazopakiwa zinazopendekezwa zinazosubiri zinazotafsiri zinazotazama zinazotumia zinazotumika zinazovitumia zingine
ziondolewe zionekane zip zipakiwe zipi zipo zisizo zisizohitaji zisizotosha zisizozidi zitaacha zitafuata zitahitaji zitakaguliwa zitakamilika zitakaposawazisha
zitakaposawazishwa zitakavyoliona zitakazoongezwa zitakuja zitalingana zitamfikia zitaondoka zitaonekana zitapotea zitarekodi zitaupata zitoshee ziwe ziweze zote
zozote zuia
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['id'] from regexp_split_to_table(btrim($w$
abaikan abu-abu account action ada adalah adanya admin administrator adminnya agama agar agen akan akhir akhirnya akses aktif aktifkan aku akun akunnya akurat
alamat alamatnya alasan alasannya alat alur alurnya aman anak ancaman anda andal anggota anggotanya angka angka-angka angkanya antara antaranya antarkata
antarponsel apa apa-apa apakah aplikasi aplikasinya arah arahan arahkan arsip arsipkan arti artikel artikelnya artinya asal asalkan asalnya asisten asli atas
atasnya atau atur aturan audio audionya autentikator awal awalan awalnya awan ayat ayat-ayat ayat-ayatnya ayatnya baca bagaimana bagi bagian bagian-bagian
bagian-bagiannya bagiannya bagikan bagus bahan bahannya bahasa bahasa-bahasa bahasa-bahasanya bahasanya bahkan bahwa baik baik-baik balasan balik baliknya bangsa
bantu bantuan bantunya banyak banyaknya baris baris-baris baru baru-baru barunya barusan batalkan batang batangnya batas baterai bawa bawaan bawah bawahnya
beberapa begitu bekerja belajar belakang belas belum benar bendera bentuk bepergian berada berakhir berakhiran berakhirnya beralih beranda berapa berarsir
berarti berasal berawal berbagi berbahaya berbalik berbeda berbicara berbicaralah berbuat berbulan-bulan berdasarkan berdatangan berdekatan beresolusi berfungsi
bergabung bergabunglah bergambar berganti bergantung bergaris bergerak bergiliran berhasil berhenti berhentinya berhubungan beri berikutnya berisi berita
berjalan berkaitan berkembang berkerabat berkuasa berlaku berlakunya berlangsung berlanjut berlingkar bermula bernama bernomor berongga berpindah berputar
bersama bersama-sama bersamaan bersifat bersih bertambah bertambahnya bertanggal bertanggung bertanya bertatap bertemu bertindak bertukar bertumpuk berubah
berukuran berupa berurutan berusia berwarna berwenang besar beserta besok betapa biarkan biasa biasanya bicara bila bilah bingkai biru bisa bisakah blok blokir
blokirnya boleh browser browser-nya buat buatan budaya buka bukalah bukan buku bulan bulanan butir butuh butuhkan cabut cadangan cadangannya cakupan cantumkan
cara cara-cara caranya cari catat catatan catatannya celah centang centangnya cepat cerita cerita-cerita cetak cipta ciri cirinya coba cocok contoh contohnya
cukup daerah daftar daftarnya dahulu dalam dalamnya dan dapat dari darinya daripada dasar dasbor data datang datangi datanya daya dekat delapan demi dengan
dengannya dengar dengarkan depan desa desimal deskripsi detail detik di dia diagnostik diajukan diakses diaktifkan diambil dianggap diarsipkan diatur diawali
dibaca dibacakan dibagi dibagikan dibahas dibahasnya dibandingkan dibatalkan dibedakan diberi diberikan dibersihkan dibiarkan diblokir dibuat dibuatnya dibuka
dibutuhkan dicadangkan dicakup dicapai dicatat dicentang dicetak dicoba dicoret dicuri didapat didengar didengarkan diekspor digabungkan diganti digerakkan digit
digunakan dihapus diharapkan dihitung dihubungi dihubungkan diikuti diingat diisi diizinkan diizinkannya dijangkau dijawab dijeda dijelaskan dijual dikaitkan
dikatakan dikelilingi dikelola dikeluarkan dikembalikan dikenal dikerjakan dikesampingkan diketahui diketahuinya diketik diketuk dikirim dikonfirmasi dikoreksi
dikunci dilakukan dilakukannya dilalui dilanjutkan dilaporkan dilengkapi dilewati dilihat dilihat-lihat dilindungi dimasukkan dimatikan dimiliki dimilikinya
diminta dimintanya dimuat dimulai dimulainya dinomori dinyalakan dipadankan dipahami dipakai dipakainya dipasang diperbaiki diperbarui dipercaya dipercayai
diperhatikan diperiksa diperlukan dipertahankan dipertimbangkan dipilih dipindah dipindahkan dipindai dipisahkan dipratinjau dipulihkan diputar dirapikan direkam
direkomendasikan diri dirinya disabilitas disalin disambungkan disampaikan disarankan disebut disebutkan disediakan disejajarkan diselesaikan disembunyikan
diserahkan disertakan disesuaikan disesuaikannya disetujui disiapkan disimpan disimpannya disinkronkan disisihkan diskusi diskusikan disorot disusun ditambah
ditambahkan ditampilkan ditampilkannya ditandai ditangani ditangguhkan ditanyakan ditarik ditaruh ditautkan ditawarkan ditebak ditempatkan ditempelkan ditemukan
diterapkan diterbitkan diterima diterjemahkan diteruskan ditindak ditinggalkan ditolak ditulis ditunggunya ditunjukkan diturunkan ditutup diubah diucapkan
diundang diunduh diunggah diurungkan diurutkan diverifikasi diwarnai docx dokumen domain dosa draf dtk dua dukungan dulu dunia dwibahasa editor eksternal email
emailnya empat enam entri fase file file-nya film filter fitur flashdisk folder folder-foldernya foldernya format formulir foto frasa fungsinya gabung gabungkan
gagal gagasan gambar gambar-gambar gambarnya ganti gantinya garis gelap gembala gembalaku gembok gender gereja geser giliran grafik gratis grup gunakan h habis
hak haknya hal hal-hal halaman halamannya hampir hanya hapus hari harus hasil hasilnya hening hentikan hijau hilang hingga hitungan hubung hubungkan hukum huruf
ibadah ide iklan ikon ikut ikuti impor info informasi ingin ini instalasi instalasinya internet intimidasi isi isian isinya istilah istilahnya item itu izin
izinkan jadi jadwal jaga jalan jalur jam jamak jangan jangkauan jarang jari jaringan jauh jauhkan jawab jawaban jawaban-jawaban jawabannya jeda jelas jelaskan
jendela jenis jenis-jenis jenisnya jika judul judulnya juga jumlah jumlahnya kabar kabel kabupaten kakek-nenek kaki kalau kali kalian kalimat kalinya kalkulator
kamera kameranya kami kamu kamus kamus-kamus kanan kanon kapan karakter karena kartu kartunya karunia karya karyanya kasih kata kata-kata kata-katanya katakan
katanya katasandi ke keadaan keadaannya kebangsaan kebanyakan kebijakan kecepatan kecil kecuali kedaluwarsa kedengarannya kedua keduanya keempat kegunaan
kehilangan kekerasan kelamin kelanjutan keliru kelompok keluar keluarkan kemajuan kemajuannya kemarin kembali kemudian kenapa kepada kepadanya keperluan kerangka
kerja kerjakan kerjanya kesalahan kesampingkan ketelanjangan ketemu ketentuan ketentuannya keterangan keterangannya ketik ketika ketikan ketua ketuk ketukan
keutuhan key kgv kharis kharub khusus kini kiri kirim kirimkan kita kitab kitab-kitab kitab-kitabnya kitabnya klaster klip kode kodenya kolom kolomnya komentar
komputer komunitas koneksi konsep konsultan konteksnya konten kontennya koordinator kosakata kosong kosongkan kotak kotaknya kredit kuasai kuisnya kumpulan kunci
kuncinya kuning kuno kurang label lagi lagu lain lainnya lakukan lalu lama lamanya lambat langkah langkah-langkah langkahnya langsung lanjut lanjutan lanjutkan
lapangan laporan laporannya laporkan latar lawanku layanan layar layarnya lebar lebarnya lebih lemah lembar lencana lengkap lengkapnya letak letakkan letaknya
lewat lewati lihat lihat-lihat lihat-lihatlah lima lingkaran lisensi lisensinya lokakarya lokal lokasi lolos lonceng luar luas lubang lukisan lulus lurus m macet
maju makin makna maknanya malah mana manual masa masalah masalahnya masih masing-masing masuk masukan masukannya masukkan masuknya mata materi mati matikan mau
mazmur md media melakukan melakukannya melalui melanggar melanggarnya melanjutkan melanjutkannya melapor melaporkan melaporkannya melengkapi melepas melepaskan
melepasnya meleset melewati melewatinya melibatkan melihat melihat-lihat melihatnya melipatnya melupakan memahami memahaminya memakai memakainya memakan
memancarkan memasang memastikan memasukkan memasukkannya mematikan mematikannya mematuhi membaca membacanya membagi membagikan membagikannya membaginya membahas
membahayakan membalas membalik membandingkan membandingkannya membantu membantunya membatalkan membatalkannya membawa membawanya membedakannya membentuk memberi
memberikan memberikannya memberinya memberitahu memberitahukan membersihkan membiarkan memblokir membobol membuang membuangnya membuat membuatnya membuka
membukanya membuktikan membutuhkannya memegang memegangnya memengaruhi memercayai memeriksa memeriksanya memerlukan memerlukannya memilih memilihnya memiliki
memilikinya memimpin memindahkan memindahkannya memindai memindainya meminta memintanya memisahkannya memori memotong mempelajari memperbaiki memperbaikinya
memperbarui memperbaruinya memperbesar memperingatkan memperkecil mempersempit mempertahankan mempertahankannya memuat memuatnya memulai memulainya memulihkannya
memunculkannya memungkinkan memutar memutarnya memutus memutuskan memverifikasi menamainya menambah menambahkan menambahkannya menampilkan menampilkannya
menandai menandainya menanyakan menarik menariknya menaruh menaruhnya menautkan menautkannya menawarkannya mencakup mencakupnya mencampur mencantumkan mencapai
mencari mencarinya mencatat mencentangnya menceritakan menceritakannya mencetak mencoba mencobanya mencurahkan mendaftar mendapat mendapatkan mendapatkannya
mendekat mendengar mendengarkan mendengarkannya mendengarnya mendesak mendorong menekan menelepon menempatkannya menempelkan menemukan menemukannya menentukan
menerapkan menerbitkan menerbitkannya menerima menerimanya menerjemahkan menerjemahkannya meneruskan meneruskannya menetapkan mengabaikannya mengadaptasi
mengaitkannya mengajukan mengaktifkan mengaktifkannya mengambil mengambilnya mengangkatnya mengantre mengapa mengarahkannya mengatakan mengatakannya mengatur
mengaturnya mengecas mengelilingi mengelola mengelolanya mengelompokkan mengelompokkannya mengeluarkan mengeluarkannya mengembalikan mengembalikannya mengenal
mengenali mengerjakan mengerjakannya mengerti mengesampingkan mengetahui mengetik mengetiknya mengetuk mengetuknya menggabungkannya menggambar mengganti
menggantikan menggantikannya menggantinya menggunakan menggunakannya menghambat menghapus menghapusnya mengharapkan menghasilkan menghemat menghentikan
menghentikannya menghilangkan menghilangkannya menghitung menghubungi menghubungkan mengikuti mengikutinya mengimpor mengingat mengirim mengirimi mengirimkan
mengirimkannya mengirimnya mengisi mengisinya mengizinkan mengizinkannya mengonfirmasi mengonfirmasinya mengosongkan menguatkan mengubah mengubahnya mengucapkan
mengucapkannya mengukur mengulanginya mengumpulkan mengunci mengundang mengunduh mengunduhnya mengunggah mengunggahnya mengurangi mengurungkannya menilai
menilainya menindaklanjutinya meninggalkan meninggalkannya meninjau menit menjadi menjadikan menjadikannya menjaga menjaganya menjangkau menjawab menjawabnya
menjeda menjelajahi menjelaskan menjual menjualnya menolak menolaknya menomori menonaktifkan menu menugaskan menuju menulis menuliskannya menumpuk menunggu
menunjukkan menunjukkannya menuntun menurut menutup menutupnya menuturkannya menyakiti menyala menyalakan menyalakannya menyalin menyalinnya menyambungkan
menyampaikan menyangkut menyarankan menyaring menyebut menyebutkan menyebutkannya menyebutnya menyediakan menyediakannya menyejajarkannya menyelesaikan
menyelesaikannya menyembunyikan menyembunyikannya menyerang menyertai menyertakan menyertakannya menyesuaikan menyetujui menyetujuinya menyiapkan menyiapkannya
menyimpan menyimpannya menyinggung menyinkronkan menyusul merah merasa mereka merekam merekamnya merekomendasikan merekomendasikannya meresetnya merinci
merupakan merusak mesin meskipun metode metodenya mikrofon milik miliki miliknya minggu minimal minta mintalah mirip mis misalnya misi mitra mnt mohon muat mudah
muka mulai mulailah muncul mundur mungkin naik nama nama-nama nama-namanya namai namanya nanti naskah negara negaranya nilai nomor nomornya notifikasi nyalakan
nyibol-deng obrolan offline oleh online operasional opsi orang orang-orang orang-orangnya orangnya organisasi organisasi-organisasi organisasinya organizations
orientasi otomatis pada padahal padanannya padanya pahami pakai paling panah panduan panduan-panduan panduannya panel panggilan panjang panjangnya pantas
pantauan para paragraf paragrafnya pasal pasal-pasalnya pasang pedoman pegangannya pekat pekerjaan pekerjaannya pelacakan pelajaran pemakaian pemasangan pembaca
pembagian pembagiannya pembaruan pembaruannya pembatas pemberi pemberitahuan pembersihan pembuatnya pemegangnya pemeriksa pemeriksaan pemeriksaannya pemilik
pemiliknya pemimpin pemindai pemirsa pemungutan pemutar pemutaran penampilan penanda penatua pencantuman pencapaian pencarian pendahuluan pendengar pendukung
penerbit penerbitan penerbitnya penerimaan penerjemah penerjemahan penerjemahnya pengamatnya pengantar pengaturan pengenalan pengerjaannya pengganti pengguna
penggunaan pengikut pengimpor pengingat pengirimnya penilaian penjelasan penjelasannya penolong penomoran penomorannya penting penuh penuturnya penyamaran
penyesuaian penyiapan penyimpanan penyimpanannya penyusunannya per peramban peran peran-peran peran-perannya perangkat perannya perapian perbaikan perbaiki
perbarui percakapan percobaan perekam perekaman pergi perhatian perhatikan perikop perikop-perikop perikop-perikopnya perikopnya periksa perilakunya peringatan
periode perjalanan perkecil perkembangan perkembangannya perkiraan perlu perlukan permanen permintaan permintaannya pernah perpustakaan persetujuan persona
pertahankan pertama pertamanya pertanyaan pertanyaan-pertanyaan pertanyaannya pertemuan perubahan perubahannya perundungan pesan pesan-pesannya pesannya peta
petanya petunjuk petunjuknya pihak pikiran piksel pilih pilihan pilihannya pimpin pindah pindahkan pindai pisah pita pitanya poin pokok pola polos ponsel
ponselnya posisi posisinya potongan pratinjau pribadi privasi program programmer prosesnya proyek publik pucat pukul puluh pun punya pustaka putar putus
putus-putus putuskan rahasia rahasiakan rangkaian rangkaiannya referensi referensinya rek rekam rekaman rekamannya rekan rekomendasi rekomendasikan rencana
rendah rentang resmi rilis ringkasan riwayat riwayatnya ruang ruangan ruas rujukan rujukannya rusak saat sah saja sakelar sakelarnya salah salin salinan
salinannya saling sama samar sambil sambungan sambutan sampah sampahnya sampai samping sampingnya sana sandi sandinya sangat saran saringan satu satu-satunya
satunya saya sebagai sebagian sebaiknya sebanyak sebelah sebelahnya sebelum sebelumnya sebenarnya sebentar seberapa sebuah sebutkan secara sedang sedangkan
sederhana sedikit segala segera sehari seharusnya sehingga seiring sejahtera sejak sejauh sejenak sekadar sekali sekaligus sekarang sekelompok sekian sekitar
sekitarnya seksual seksualnya selagi selalu selama selamanya selangkah selanjutnya selesai selesaikan selesainya selisih selulernya seluruh seluruhnya semakin
sembunyikan sementara semestinya semua semuanya semula sendiri sendiri-sendiri sendirian sendirinya sengaja seorang sepanjang sepanjangnya separuh seperti sepi
sepuluh serangan serangkaian sering serta sertakan serupa server servernya seseorang sesering sesuai sesuatu sesudah sesudahnya sesuka setahun setara setelah
setelahnya setempat setengah setiap setidaknya setujui siap siapa siapkan sibuk sidik silang simpan singkat singkatan singkatnya sini sinkronisasi sinyal sisa
sisanya sisi situ situs skala sorotan spasi spreadsheet standar status statusnya struktur studi suara suasana suatu sudah sudutnya suku sulit sumber sumbernya
sumur sungai supaya susun susunan syarat tab tabel tablet tadi tadinya tafsiran tagihan tahap tahap-tahap tahap-tahapnya tahapnya tahu tahun tahun-bulan-hari
tambah tambahan tambahannya tambahkan tampak tampil tampilan tampilannya tanda tangan tanggal tanggalnya tangkapan tanpa tanpanya tanya tanyakan tapi target
targetnya tarik taruh tautan tautannya tautkan tawaran tawarkan tayang tebal teks teksnya telah telepon teleponnya teman tempat tempatnya tempel tempelkan
templat templatnya temukan tentang tepat tepinya terakhir terakhirnya terang terbaca terbanyak terbaru terbarunya terbitkan terbuka tercakup tercantum tercapai
tercatat terdaftar terdengar terdiri terekam terhadap terhapus terhenti terhubung terima terisi terjadi terjawab terjemahan terjemahkan terkait terkirim terkunci
terlalu terlampir terlebih terlihat termasuk termuat terorisme terpakai terpasang terpengaruh terpilih terpisah terputus tersambung tersampaikan tersebut
tersedia tersendiri tersimpan tersinkron tersisa tertahan tertaut tertentu tertinggal tertua tertulis terunggah terus teruskan terverifikasi tetap tetapi
tetapkan tiap tiba tidak tiga tim tim-tim timnya tinggalkan tingkat tingkat-tingkatnya titik titik-titik titiknya token toko tokoh tokoh-tokoh tolak tolaklah
tolong tombol tombolnya total tugas tujuan tulis tulisan tuliskan tunggu tunjukkan tur turun tutuplah ubah ucapkan ukuran ukurannya ulang ulangi ulangnya ulasan
umum undang undangan unduh unduhan unduhannya unggah unggahan ungu untuk untuknya urungkan urutan urutannya usang utama utamanya utuh v versi versi-versinya
versinya video video-video wajar wajib waktu waktunya warna warnanya web xlsx ya yakin yang zip
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['tl'] from regexp_split_to_table(btrim($w$
aalis aalisin abalang abot abutin access account action adaptasyon address admin administrator agad agent agwat akin aking aklat aklatan akma ako aktibidad
aktibo alam alerto alibughang alin aling alinman alinmang alisin alituntunin alok amin aming anak ang anim ano anong antas anuman anumang anupaman anyo anyong
apat apektado apoy app aprubahan aralin araw araw-araw archive artikulo artikulong assistant asul at atin ating audio authenticator available awit awtoridad ay
ayon aytem ayusin ba bababa babaguhin babala babalik babantayan babasahin backup bagay bago bagong baguhin bahagi bahaging bakante bakit balangkas balewalain
baligtarin balik balik-salin balita balon bandang bandila bang banggitin bansa bansang bar basahin basta basurahan bata baterya bawat bawiin bayan berde berdeng
beripikado bersiyon bersiyong beses bibigyan bigyan bihirang bilang bilis bilog binabago binabanggit binabasa binabawi binago binagong binasa binawi binibigyan
binibilang binigkas binigyan binilang binubuksan binubuksang binubura binuksan binura biyaya blangkong bloke bokabularyo bold borador boses boto brief browser
bubble bubukas bubuksan bubuo buburahin bubuuin build bukas buksan bula bumabalik bumabanggit bumabasa bumalik bumibilang bumiyahe bumukas bumuo buo buod buong
burahin button buuin buwan buwan-buwan buwang cable calculator camera caption card carob channel character charger charis chat checkpoint clip code column
computer configuration content cross dadaan dadaanan dadalhin dahil dahilan dala dalawa dalawang dalhin daliri daloy dami dapat darating dashboard data dati
dating demo detalye device diagnostics digit diksiyonaryo diksiyonaryong diksyunaryo din dina-download dinadaanan dinadala dinaraanan ding direksiyon diretso
distrito dito divider docx dokumento domain doon download drawing drive drowing dulo dumaan dumadaan dumarating dumating dumidilim ebanghelikal editor ekis
eksaktong email endpoint entry error espasyo espasyong export external field file filter fingerprint flash folder form format gaano gabay gagamit gagamitin
gagawa gagawin galing gamit gamitin ganito ganitong ganiyang ganoon ganoong gawa gawain gawaing gawan gawang gawin gawing gaya gilid ginagamit ginagawa
ginagawang ginamit ginawa gitling globo grupo guhit gulang gumagamit gumagana gumagawa gumamit gumana gumawa gumigilid gusto gustong haba habang habulin hahatiin
hahayaan hakbang hal halimbawa halip halos hanapin hanay handa handang hangga't hangganan hanggang harap hati hatiin hatol hawak hayaang hayagang hdy higit
hihiling hihilingan hihilingin hihingin hihinto hilera hilerang hiling hilingan hilingin hinahanap hinaharap hinahati hinahayaan hinati hindi hinihiling
hinihilingan hinihingi hinihinging hinihintay hiniling hinilingan hintaying hinto hinubog history hitsura hiwalay home hulaan huli huling humabol humahadlang
humihikayat humihiling humihingi humihinto humiling humingi huminto humusga hurno huwag i-archive i-block i-clear i-download i-drag i-drop i-edit i-eexport
i-filter i-host i-install i-link i-load i-off i-on i-paste i-pause i-play i-publish i-record i-reinstall i-reload i-renew i-report i-reset i-restart i-save
i-scan i-sign i-slide i-stream i-tap i-type i-unblock i-undo i-update i-upload ia-archive ia-upload iaalok ialok iangkop iba iba't iba-iba ibaba ibabahagi
ibahagi ibalik ibang ibe-backup ibenta ibibigay ibig ibigay ibinaba ibinabahagi ibinabahaging ibinahagi ibinalik ibinibigay ibinigay icon ida-download idagdag
idaragdag ideya idinadagdag idinagdag idinaragdag iguguhit iguhit ihahambing ihahatid ihambing ihanda ihatid ihinto iho-host ii-scan iimbitahan iisa iisang
ikalawang ikandado ikaw ikonekta ilagay ilalagay ilalathala ilalim ilan ilang ilapat ilathala ilegal ili-link ilinipat ilipat ilog imbitahan imbitasyon
imbitasyong iminumungkahi impormal impormasyon import importer in in-import in-off in-on ina-upload inaalis inaangat inaasahan inalis inangkop inbox incognito
ingay ini-publish ini-report ini-scan iniaalok inihihinto iniimbak iniimbitahan iniingatan iniiwan inilagay inilalagay inilalathala inilathala inilista
inimbitahan inirerekomenda inirerekomendang iniulat iniuulat iniwan ino-off ino-on install insulto integridad internet invoice inyo io-off io-on ipa-publish
ipadala ipagagawa ipagawa ipagbili ipakita ipaliwanag ipapadala ipapakita ipapasa ipasa ipe-play ipinadala ipinagbibili ipinakita ipinapadala ipinapahintulot
ipinapakita ipinarinig ipinasa ipinasyang ire-record irekomenda isaayos isalaysay isalin isama isang isantabi isara isasalaysay isasalin isasama ise-save ise-set
isina-sign isinagot isinama isinantabi isinasaayos isinasalin isinasama isinasantabi isinasara isinulat isinusulat isinusumite iskedyul istruktura isulat
isusulat ita-tap ita-type itaas itabi itago itakda itala itatala itatanong itatapon item itigil itinabi itinakda itinakdang itinala itinama itinanong itinatago
itinatala itinatanong itinatype itinitigil itinitiklop itinutuloy itinype ito itong itsura ituloy itutok ituturing itututok iulat iwan iwanang iyan iyo iyon
iyong ka kaalaman kaaway kabago kabanata kabanatang kabilang kabuuan kagamitan kahaba kahalaga kahapon kahihiling kahilingan kahilingang kahit kahon kahong
kahubaran kahulugan kaibigan kailan kailangan kailangang kailanman kaisipan kakailanganin kakalimutan kalagayan kalahati kalapit kalayo kaliwa kamakailan
kamakailang kami kaming kampana kamukha kanan kanang kandado kang kanila kanilang kanino kaniya kaniyang kanon kanya kapag kapalit kapansanan kapareho kaparehong
kapwa karahasan karami karamihan karaming karaniwan karaniwang karapatan karapatang-ari karugtong kasabay kasalanan kasali kasalukuyan kasalukuyang kasama
kasamahan kasamahang kasapi kasarian kasaysayan kasinlapad kasunod kasya kataas katabi katahimikan katanggap-tanggap katapusan katotohanan katotohanang katumbas
kaugnay kaugnayan kaunti kaunting kausap kay kaya kayang kayo kayong kaysa key kikilalanin kilala kilalanin kinabibilangan kinalalagyan kinalaman kinaroroonan
kinokopya kinopya kinuha kinumpirma ko kokontakin koleksiyon kolum komentaryo komento komunidad kondisyon koneksiyon koneksyon kong konsepto konsultant konteksto
koordinador kopya kopyahin kopyang kukuha kukunin kulang kulay kultura kumikilala kumokonekta kumonekta kumonektang kumopya kumpara kumpirmahin kumpleto kumpol
kumuha kumukuha kumusta kung kusa kusang kuwento labas label laging lagyan lahat lahi laki laktawan lalabas lalong laman lamang lampas landas lang larawan
larawang layunin ledger letra letrang libreng lider ligtas liit likod lila lilipat limang limitasyon linggo linggo-linggo linggong linisin link linya linyang
lisensiya lisensiyang lisensyang listahan listahang listing litrato live local lokal lokasyon lola lolo't loob lugar luma lumabas lumago lumalabag lumalabas
lumalago lumalayo lumang lumapit lumilipat lumipat m ma-download ma-load ma-on ma-play ma-record ma-refresh ma-reinstall ma-reset ma-save ma-scan ma-sync
ma-update ma-upload maa-undo maa-upload maaalis maaari maaaring maaasahang maabot maaga maaprubahan maayos maba-block mababa mababago mababasa mabasa mabibilang
mabigyan mabilis mabubuksan mabubura mabuksan mabura mabuti mada-download madalang madalas madaling madilim mag-aapruba mag-alis mag-angkop mag-download
mag-e-expire mag-edit mag-host mag-i-scan mag-iiwan mag-imbita mag-import mag-install mag-link mag-load mag-o-on mag-offline mag-online mag-play mag-print
mag-publish mag-record mag-restart mag-save mag-scan mag-sign mag-sync mag-type mag-update mag-upload mag-zoom magagamit magagawa magagawan magamit magandang
magawa magbabago magbabala magbago magbahagi magbakante magbasa magbenta magbubukas magbukas magbura magda-download magdagdag maghahati maghanap maghati
maghihintay maghintay magiging maging magkabilang magkaiba magkaibang magkakalapit magkakapatong magkakaroon magkakasabay magkakasama magkakasamang magkakaugnay
magkalapit magkalayo magkamali magkapareho magkaroon magkasama magkatugma magkita maglagay magmarka magpa-publish magpakita magpalit magpapabuti magpapadala
magpapasok magpapatuloy magpasa magpasya magpatuloy magpe-play magre-record magre-restart magrebisa magrekomenda magrepaso magrerepaso magsa-sign magsalita
magsasalaysay magsasama magsasara magsimula magsimulang magsisimula magsusulat magta-type magtabi magtago magtakda magtala magtalaga magtanong magtapos
magtatanong magtrabaho mahaba mahabang mahahalagang mahahanap mahahati mahalaga mahanap mahati mahigit mahigpit mahina mahingi mahirap mai-link mai-record
maialok maibabahagi maibabalik maibahagi maibalik maibibigay maibigay maidadagdag maidadala maihahanay maihahatid maiikling maiimbitahan maikling maikokonekta
mailagay maili-link maililipat maipadala maipakita maipapadala maipapakita maipapakitang maipapasok maisama maisasama maisasara maitakda maiuulat maiwan
makabalik makagagamit makagagawa makagawa makahabol makahihiling makakabasa makakagawa makakahiling makakakita makakakuha makakalipat makakapag-import
makakapag-rekord makakapag-save makakapagbahagi makakapili makakarating makakasagot makakatulong makakonekta makakuha makakukuha makalipat makalkula
makapag-download makapag-iimbita makapag-imbita makapag-sign makapag-sync makapag-uulat makapagbabago makapagbahagi makapagbibigay makapagbigay makapaghanap
makapagpadala makapagpapahintulot makapagpapakita makapagpapalit makapagpapapasok makapagpapasok makapagpapatibay makapagrerepaso makapagsasalin makapagsisimula
makapagtabi makapagtatala makapagtrabaho makapamamahala makapapasok makapasa makapasok makararating makarating makasali makasiguro makasingit makatipid
makatutulong makikilala makikinig makikipagpalit makikita makinig makita makokonektahan makokopya makopya makuha makukuha makukulayan malabong malagay malagyan
malakas malaki malaking malalabong malaman malapad malapit malayo mali maliban maliit maliliit malinaw maling mamatay mamaya mambabasa manakaw mananatili
manatili mangyayari mano-mano mapa mapa-publish mapagkakatiwalaan mapagpipilian mapagsarhan mapakinggan mapalitan mapang mapanganib mapapadalhan mapapakinggan
mapapalitan mapapasok mapapayagan mapatugtog mape-play mape-preview mapipili mapupunta mapusyaw maputol marami maramihan maraming mare-record mare-restore
marerepaso marinig maririnig marka markang marker marunong mas masa-sign masabi masagot mase-save masimulan masira masundan masuri masuspinde masusundan masusuri
masyado masyadong mata mataas matagal matanggap matapos matatanda matatanggap matatapos materyal materyales matingnan matitira matutulungan maubos maulit
maunawaan mawala mawalan mawawala mawawalang may may-ari may-kulay mayroon media memory mensahe mensaheng menu messaging mga mikropono milestone min minarkahan
minsan minuto mismo mismong miyembro mo mobile mong ms mukhang mula muli muling muna munang mundo mungkahing na na-a-upload na-block na-download na-link na-load
na-off na-on na-publish na-record na-refresh na-renew na-restore na-save na-scan na-set na-tap na-type na-undo na-update na-upload naa-upload naaayos naalis
naaprubahang naayos nababagay nababasa nabibilang nabilang nabubuksan nabuksan nabura nadagdag nadala nag-a-update nag-a-upload nag-aapoy nag-aaral nag-alis
nag-freeze nag-i-stream nag-iimbita nag-imbita nag-load nag-online nag-publish nag-record nag-save nag-scan nag-set nag-sync nag-ulat nag-upload nagagawa nagalaw
nagamit nagawa nagawang nagbabago nagbabahagi nagbabasa nagbago nagbibigay nagbigay nagbo-broadcast nagbubukas nagbukas nagcha-charge nagda-download nagdadagdag
nagdaragdag naghahanap naghahanda naghahati naghahatid naghihintay nagiging naging nagkakahanapan nagkakandado nagkakaugnay nagkamali nagkaroon nagkasya nagkita
nagkonekta naglalagay naglalaman naglilista naglo-load nagmamarka nagmumungkahi nagpadala nagpanatili nagpapaalam nagpapaiba nagpapaliwanag nagpapangkat
nagpapasok nagpapasya nagpapatakbo nagpapatuloy nagpatuloy nagpe-play nagre-record nagrepaso nagrerekomenda nagrerepaso nagsa-sign nagsasabi nagsasalin
nagsasalita nagse-save nagse-set nagsi-sync nagsimula nagsisimula nagtala nagtanong nagtatabi nagtatakda nagtatanong nagtatapos nahahanap nahahati nahanap
nahiling nahuhuli nahusgahan naibahagi naidagdag naihatid naiiba nailalagay nailapat nailathala naipadala naipadalang naipapadala naipit nairerekord naisalin
naitabi naiwan naka-block naka-bold naka-configure naka-highlight naka-install naka-link naka-load naka-lock naka-off naka-on naka-online naka-save naka-set
naka-sign naka-sync nakaayos nakabahagi nakabinbin nakabukas nakakagawa nakakahanap nakakakita nakakakonekta nakakandado nakakandadong nakakarating nakakasakit
nakakonekta nakalaan nakalagay nakalakip nakalipas nakalista nakalistang nakanumero nakapagbabahagi nakapalibot nakapaloob nakapasa nakapasok nakapila nakarating
nakasaad nakasaksak nakasalalay nakasulat nakatabi nakatago nakatakda nakatala nakatutulong nakikinig nakikita nakinig nakita nakitang nakuha nakukuha nalampasan
nalinis namamahagi namamahala namin naming nananatili nananatiling nang nangangahulugang nangangailangan nanggagaling nangyari nangyaring nangyayari napakahusay
napakinggan napalitan napansin napapakinggan napapasok napapatugtog napili napiling napipili napupunan napupunta naputol narepaso narinig naririnig narito naroon
nasa nasaan nasabi nasagot nasasagot nase-save nasimulan nasira nasisimulan nasuri nasyonalidad natanggap natanggihan natapos nating natitira natitirang natuloy
natural naubos nauna naunang naunawaan nauuna nauunawaan nawala nawawalang nayon network ng ngayon ngayong ni ni-record nila nilagyan nilaktawan nilalaman
nilalamang nilang nili-link nilo-load nina ninakaw nire-record nirerepaso nito nitong niya niyang niyon noon noong note notepad notification numero nyibol-deng o
offline online oo operasyon opsiyon opsiyonal oras orasan organisasyon organisasyong organizations orihinal oryentasyong out pa paalala paalalang paano pababa
pabalik pabalik-balik pag-aalok pag-aaral pag-aayos pag-apruba pag-aralan pag-atake pag-block pag-charge pag-download pag-endorso pag-i-install pag-ibahin
pag-install pag-play pag-record pag-set pag-sign pag-sync pag-tap pag-type pag-update pag-upload pag-usad pag-usapan pag-uugali pagba-block pagbabago pagbabagong
pagbabahagi pagbabalik pagbabanta pagbalik pagbasa pagbilang pagbisita pagbubukas pagbukas pagbuo pagdaragdag pagdating pagdugtungin page paggamit paggana
paggawa pagguhit paghahanap paghahati paghambingin paghihintay paghiwalayin pagitan pagkaka-type pagkakaayos pagkakaiba pagkakakilala pagkakamali pagkakapili
pagkakasabi pagkakasalin pagkakasulat pagkakasunod pagkakasunod-sunod pagkakataon pagkakataong pagkakatiwalaan pagkalipas pagkasara pagkatapos pagkatiwalaan
pagkikita pagkilala pagkilalang paglalakad paglalarawan paglalathala paglilibot paglinis paglipas pagnunumero pagnunumerong pagpapadala pagpapakita pagpapangalan
pagpapatakbo pagpasok pagpili pagpindot pagpipilian pagpipiliang pagre-record pagrepaso pagrepasong pagrerekomenda pagsabi pagsali pagsaling pagsamba pagsasabi
pagsasalaysay pagsasalin pagsasalinan pagsilip pagsisimula pagsubaybay pagsubok pagsulat pagsunod pagsusulit pagsusuri pagsusuring pagtanggap pagtingin pagtulong
pagwawasto pahina pahinang pahintulot pakanan pakay pakikinggan pakikinig pakikipag-usap pakinggan palaso palasong palatandaan paligid paliitin palitan paliwanag
pamagat pamahalaan pamamagitan pamamahala pamamahalaan pamamaraan pamamaraang pambu-bully pambungad pampublikong panahon panahong pananagutang pananakit
pananakot pananalita pananalitang pananampalataya pananatilihin panatilihin panatilihing pandulong pang pangalan pangalanan pangalang pangangatwiran panganib
pangkalahatang pangkat pangunahing pangungusap panig panimula panimulang pansinin pantangi papalit papalitan papapasukin papasok papasukin papayagan papunta para
paraan paraang parang pare-pareho pareho parehong parirala pasalihin pasalita pasalitang paseksiyon paso password pastol pasukin pasulong pataas patakaran
patalastas pati patlang pattern patuloy patunayang patungo patungong paulit-ulit paunawa paunawang pausarin payagan pelikula pero persona personal petsa petsang
phone pili piliin piliing pina-publish pinag-iwanan pinag-uukulan pinaggawan pinaghahatian pinaglagyan pinagmulan pinagmulang pinagsasalinan pinagsasaluhang
pinagsimulan pinagtatrabahuhan pinakabago pinakabagong pinakahuli pinakaluma pinakamadilim pinakamahusay pinakamalaking pinakamalamang pinakamalapit
pinakamapusyaw pinakamaraming pinakamatagal pinakikinggan pinakinis pinananatili pinanatili pinangalanan pinangangalanan pinanggalingan pinaniwalaan pinapadalhan
pinapanatili pinapangalanan pinapasok pinapatakbo pinapayagan pinapayagang pinasasali pinayagan pindutin pine-play pinili piniling pinipili pinta pinuno
pinuntahan pipili pipiliin piraso pixel plano play player point por posible preview pribado print privacy problema problemang profile program programa programmer
progreso proyekto proyektong pts publiko publisher pulang pumapasok pumasa pumayag pumili pumipili pumunta puna punan punang puno punto puntos pupunan pupunta
putol-putol putulin puwang puwede puwedeng puwesto quest rec record recorder recording ref reference rekomendasyon rekording release relihiyon repasuhin report
resolusyon resulta rin ring rito roadmap roon s sa saan saang saanman sabay sabay-sabay sabihin sabihing sadyang sagot sagutin saka saklaw saklawin sakop
saksakan salin salita salitang salungguhit sampung sandali sandaling sanggunian sangguniang sapat sarili sariling sasabihan sasabihin sasagot sasagutin sasali
sasama scanner screen screenshot secret segundo seksiyon seksiyong sekswal serbisyo serbisyong server services session setting settings setup share share-alike
sheet si sigurado sila silang silid simbahan simpleng simula simulan sinabi sinagot sinasabi sinasabihan sinasagot sinasalita sinasang-ayunan sine-save singsing
sino sinuman sinumang sinusundan sinusunod sinusuri sipi siping sirain sirang site siya siyang source speech spreadsheet stop storage store stream subok subukan
subukang sukatang sukatin sulatan sulit sulok sumagot sumali sumasagot sumasaklaw sumasang-ayon sumubok sumulat sumunod sumuri sumusubok sumusulat sumusunod
sundan sunod-sunod suriin susi susing susubok susundan susunod susuri susuriin switch sync tab tabi table tablet taga taga-labas tagagawa tagapakinig tagarepaso
tagarepasong tagasalin tagasunod tagasuri taglayin tagubilin tahimik takbo talaan talababa talaga talahanayan talahuluganan talakayan talang talata talatang tama
tamang tandaan tanggalin tanggapin tanggihan tanging tanong tanungin tao taon taong tap tapos tapusin target tatak tatanggihan tatapos tatlong tawag team teksto
tekstong telepono teleponong template termino terminong terorismo text timing tina-type tinanggap tinanggihan tinap tinapos tinatanggap tinatapos tinatawag
tingin tingnan tinitingnan tinitipon tinulungan tinutukoy tinype titigil titik titingnan tiyak token toolbar trabaho tray tsart tsek tubig tugma tugon tuklasin
tulad tuldok tulong tuloy tulungan tulungang tuluyan tumahimik tumalon tumanggap tumatakbo tumatanggap tumingin tumitingin tumugma tumutugma tumutugmang
tumutugtog tumutulong tunay tungkol tungkulin tungkuling tunog tuntunin tuntuning tutulong tuwid tuwing ulap ulat ulit ulitin umaabot umabot umalis umangkop
umiikot umiiral umusad umuusad una unang up upang update updated upload uri uring usapan v value video voice wala walang walong wasto wastong web website wika
wikang window workshop workspace xlsx yugtong zip
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['ha'] from regexp_split_to_table(btrim($w$
a a'a abada abar abin abokan aboki abokin abu abubuwa abubuwan abubuwanku abubuwanmu abubuwansa abubuwanta abun account action adadin adana adanawa addini
addininsu adireshi adireshin adireshinku adireshinsa aika aikawa aiki aikin aikinka aikinku aikinsa aikinsu aikinta aiko aiku ainihi ainihin ajiya ajiyar
ajiyarku ajiyarsa ajiyarsu ajiyarta ajiye ajiyewa ajiyu aka akai-akai ake akwai akwati akwatin akwatunan akwatunansu al'ada al'umma al'ummarsu alama alamar
alamarsa alamarsu alamomi alamomin alaƙa alhakin alheri allo allon allonta alƙaluma alƙaluman ambaci ambata ambato ambaton amfani amfanin amince amincewa aminci
amma amsa amsar amsarku amsarta amsata amsawa amsoshi amsoshin amsoshinku amsoshinsa an ana asali asalin asalinsa asalinsu asusu asusun asusunku asusunsa
asusunsu auna aya ayar ayarsa ayoyi ayoyin ayoyinka ayoyinsa ayoyinsu ayyana ayyuka ayyukan aƙalla ba babba babban babbar babi babi-babi babin babobi babobin
babobinsa babu bai baki bambancewa bambanci bambanta banza bar barazana bari barin barinsa barku batir batsa baya bayan bayanai bayanan bayananku bayanansa
bayanansu bayananta bayani bayanin bayaninku bayaninsa bayaninsu bayansa bayanta bayar bayarwa bayyana bayyananniya bi bidiyo bidiyon bidiyoyi bidiyoyin bin
bincike binciken bincikenku bincikensa bincikensu bisa bita bitar bitarku bitarsa bitarsu bitoci bitocinsa bitocinta biyan biyar biye biyo biyu biyun buga bugawa
burauza burauzar burauzarku burauzarta buri burin burinsa burinsu buƙace buƙaci buƙata buƙatar buƙatarku buƙatarsa buƙatarsu buƙatarta buƙatu buƙatunku buƙatunsu
buɗe buɗewa caja caji cajin can cancanci canja canjawa canje-canje canje-canjen canje-canjenka canje-canjenku canje-canjensu canji canjin canjinku canjinsa canza
canzawa card ce cewa charis ci cibiyar cika cikakken cikakkiyar cike ciki cikin cikinku cikinmu cikinsa cikinsu cikinta cim cimma cin cire cirewa ciyar coci
cocin cutar cutarwa da da'ira dabam daban daban-daban dace daftari daftarin daftarinku daftarori daga dai daidai daidaita daidaituwa daina dakata dakatar
dakatarwa dakatawa dalilan dalili dalilin dalilinku dalilinsa dalla-dalla dama damar damarsa dangantaka danna darasi darussa data dattawa dawo dawowa daƙiƙa
daƙiƙoƙi daƙiƙu daƙiƙun daɗe daɗewa daɗin diddigi din-din-din docx dogara doka dokokin dokokinku dole domin dominku dominsa dominsu don duba duban dubanku dubawa
dubawar dubawarku dubawarsa dubawarsu dubawarta duhu duk duka dukan dukansa dukkan dukkansu duniya dushe dushewa e ee fage fahimce fahimta falle-fallen fallen
fara farawa farawarsa farko farkon faru faruwa fasali fasalin fassara fassarar fassararku fassararsa fassararsu fassararta fassarawa fassarori fassarorin fatan
fayil fayiloli fayilolin fayilolinku fayilolinsa faɗa faɗar faɗe faɗi faɗin faɗinsa faɗinta fenti fi filashin filaye filayen filayensu fili filin fim fina-finai
fina-finan fita fitar fitarwa fitarwar fito fitowa fiye folda foldar foldodi foldodin foldodinta foldoji foldojinsa fom furuci fuska ga gab gaba gabace gaban
gabanku gabansa gabansu gabanta gabata gabatarwa gabatarwar gaggawa gajeren gajeriyar gajerun gajimare gama game gan gane gangan gani ganin ganinsa ganinsu
ganinta gano gare gargajiya gargaɗi gargaɗin gari garke gaskata gaske gaskiya gaya gayyace gayyaci gayyata gayyatar gayyatarku gayyatarsu gayyato gefe gefen
gefenta gefunansa gibi gida gidan gina ginin ginshiƙai ginshiƙan ginshiƙi ginshiƙin girka girkawa girkawarsa girma girmama girmamawa girman girmansa girmansu
gizo gizon gizonku gizonmu gobe gode goge gogewa goma goyon guda gudana gudanar gudanarwa gudanarwar gudu gunduma gungurawa guntattakin guntaye guntu guntun
gurbi gurbin gurbinsa gurguje gutsure gutsuttsure gwada gwadawa gwaji gwajin gwargwadon gyara gyaran gyarawa gyare-gyare gyare-gyaren hagu haka hakan halayensu
hali halinsa hana hankali hannu hannun hanya hanyar hanyarta hanyoyi hanyoyin har hari harshe harshen harshenku harshensa harshensu harsuna harsunan harsunanku
harsunanmu harsunansa harsunansu haruffa hasashe haska haskaka haske hawa hayaniya hayaniyar haƙƙin haƙƙinsa haƙƙoƙi haƙƙoƙinku haɗa haɗari haɗawa haɗe haɗi
haɗin haɗinku haɗinsa haɗinta haɗu haɗuwa hdy hidimar hira hoda hoto hoton hotona hotonku hotonsu hotuna hotunan hotunansu hukuma hukumance hukunci huɗu ibada
idan ido ikilisiya iko ila illa imel in ina incognito inda inganci intanet inuwa iri irin irinta isar isasshen iso isowa ita iya iyaka iyakar izini izinin
izininsa ja jadawalin jagora jagoran jagorantar jagorar jagorarku jagorori jagororin jagororinsa jagororinsu jam'i jama'a janye janyewa je jefa jera jere jeri
jerin jerinku jerinsu ji jikin jima'i jimilla jimillar jimlar jin jinkirta jinsinsu jinƙai jira jiran jiya jumla juna juya juyawa ka ka'idoji kabila kada kafa
kafin kafinsa kafinta kai kaina kaiwa kakanninmu kalkuleta kallo kallon kallonsa kallonta kalma kalmar kalmarku kalmarsa kalmarsirri kalmarsu kalmarta kalmomi
kalmomin kalmominku kalmominmu kalmominsa kalmominsu kama kamanni kamar kamata kammala kammalawa kamo kan kanku kansa kansu kanta kanun karanta karantawa karanto
karatu karatun karatunku karkasa karob karon karya karye karɓa karɓar karɓarta karɓaɓɓe karɓe karɓi kasa kasance kasancewa kashe kati katin katinsa katse katuna
kauri kawai kawo kaya kayan kayanku kaɗai kaɗan ke ketare kewaye key keɓe kibiya kima kira kiran kiransa kiranta kiyaye ko ko'ina kofe kofin kogin koma komai
komawa kore kowa kowacce kowace kowane kowanne kowannensu koyaushe koyo ku kuka kuke kula kulawa kulawarku kulle kullum kuma kumfar kun kuna kundin kunna kunnawa
kunne kunnu kunnuwa kurakurai kusa kusan kusan-kusan kuskure kuskuren kusurwa kusurwarsa kutsawa kuɗi kwafa kwafar kwafawa kwafe kwafi kwafin kwafinku kwafinsa
kwafinsu kwafo kwamfuta kwamfutarku kwana kwanaki kwanakin kwanakinsa kwanan kwandon kwandonsa kwatanta kwatantawa kyakkyawan kyamara kyamarar kyamararta kyau
kyauta kyawawan labarai labari labarin lafiya laifi lalace lamba lambar lambarku lambarsa lambarsu lambarta lambobi lambobin lambobinsa lambobinsu lasisan lasisi
lasisin lasisinsa lasisinta launi launin launinsa layi layin layinsa layuka layukan link lissafa lissafawa lissafi lissafin lissafinku litattafanku littafi
littafi-littafi littafin littattafai littattafan littattafansa liƙa liƙawa loda lodawa lodawar lokaci lokaci-lokaci lokacin lokacinta lokuta lokutan lura m ma
ma'ajiyar ma'ajiyarsa ma'ana ma'anar ma'anarsu ma'anarta ma'auni mabuɗan mabuɗi mabuɗin mabuɗinku madadin madadinsa madadinsu madaidaici mafari mafi mafita
magana maganar mahaɗa mahaɗai mahaɗan mahaɗanta mahaɗi mahaɗin mahaɗinta mahimman mai maido maimaita maimakon maki makirufo makiyayi makiyayina mako makon
makonni makunnai mallaka mallakar mallakarsa mana manhaja manhajar manhajarku manhajoji manna manta manufa manufar manyan mara marar maras marasa masa masani
masanin mashawarci mashawarta masu mata mataimaki matakai matakan matakanku matakansa mataki mataki-mataki matakin matakinsa matattara matsa matsala matsalar
matsalarsa matsalolin matsar matsarwa matsayai matsayan matsayansu matsayi matsayin matsayinku matsayinsa matsayinsu mawallafi mawallafin mayar maye maƙala
maƙalar maƙale maƙalu maƙalun maƙiyana maɓallai maɓallan maɓalli maɓallin maɓallinsa maɓallinta me memba membobi membobin membobinta menene menu mini minti
mintoci mintuna misali misalin miƙa motsa motsawa ms mu mubazzari muddin muhimman muhimmancin muhimmi muhimmin muhimmiyar muka muke muku mun muna murya muryar
muryarku muryoyinsu musamman musanya musu mutane mutanen mutanensa mutanensu mutum mutumin mutunci na na'ura na'urar na'urarku na'urarsu na'urori na'urorin
na'urorinsu naka nakasarsu nake naku namu nan nasa nasarori nashi nassi nassin nassinku nassinsa nassoshi nassoshin nassoshinsa nassosi nassosin nassosinku
nassosinsa nassosinsu nasu nata nau'i nau'in nau'o'in nauyin nauyinsa nawa nazari nazarin naɗa naɗar naɗawa naɗe-naɗe naɗe-naɗen naɗe-naɗenku naɗe-naɗensa
naɗe-naɗensu naɗi naɗin naɗinku naɗinsa naɗinta ne nema neman nemi nemo nesa ni nisa nisan niyya nufi nufin nuna nunawa nyibol-deng organizations pixels project
projects quests ra'ayi ra'ayinku raba rabawa rabe-rabe rabi rabin rage rahotanni rahotannin rahoto rahoton rahotonku rahotonsa ranar rarrabawa rasa riga rijiyar
rikodi riƙa riƙe riƙewa riƙonsa roƙa roƙe roƙi roƙo roƙon rubuce rubuta rubutawa rubutu rubutun rubutunka rubutunsa rufe rukuni rukunin rukuninku rukunoni
rukunonin rumbun ruwan s sa sa'a sa'ad sa'an sa'o'i saba sababbi sababbin sabar sabarsa sabarta sabbin sabis sabo saboda sabon sabunta sabuntatta sabuntattu
sabuntawa sabuntawar sabuntawarsa sabuntawarsu sabuwa sabuwar sace sadarwa sadarwar sadarwarku sai saita saitawa saitin saituna saitunan saitunanku saka
sakamakon sakan sakawa sake sakin sama saman samansa samar same samfoti samfotin samfura samfuran samfuri samfurin samfurinsa samfurinsu sami samo samu samun
samunsa samunsu samuwa san sanar sanarwa sanarwar sanda sandansa sandar sanduna sanin sannan sanya sarai sarari sarrafa sashe sashen sashenku sashensa sashinsa
sassa sassan sassanku sassansa sau sauka sauke saukewa saukewar saukewarsa saura sauran sauransu saurara saurare saurarensa saurari sauraro sauraron sauraronsa
sauri saurin sauti sautin sautinsa sautinsu sautinta sautukan sauya sauyawa sauƙaƙaƙƙe sauƙi sauƙin sayar sayarwa saƙo saƙon saƙonku saƙonnin saƙonsu saɓa sha
sha'awarsu shafa shafar shafe shafi shafin shafinku shafinsa shafinta shafuka shafukan shafukansu shago shagon shaida sharansa sharaɗi sharaɗin sharhi sharhin
sharhinku sharhinsu sharuɗɗa sharuɗɗan sharuɗɗansa shawara shawarar shawararsa shawararsu shawarwari shawarwarin shekara shekarar shi shida shiga shigar shigarku
shigarwa shigarwar shigo shiri shirin shiru shirun shirya shiryawa shiryayyun shirye shirye-shirye shugaban shugabanni shunayya shuɗar shuɗi siffa siffar siffofi
siffofin siga sigar sigarku sigarsa sigarsu sigina sigogi sigogin sigoginku sigoginsa sigoginsu sikanin sirri sirrin sirrinku sirrinsa so soke son sosai su suka
suke sun suna sunan sunana sunanku sunansa sunansu sunanta sunaye sunayen sunayensu sura surar ta ta'addanci tabbata tabbatar tabbatarwa tabbatarwar
tabbatarwarku tablet tacewa tacewar tafe tafi tafiya taga tagar taimaka taimakawa taimake taimaki taimako taimakon takardar takardun take taken taku takwas
talatin talla tallafawa tambaya tambayar tambayarku tambaye tambayi tambayoyi tambayoyin tambayoyinsa tambayoyinta tana tanderu tara tare tarihi tarihin
tarihinsa tarihinsu taron tasa tashin taska tasu taswira taswirar taswirarsa taswirarsu taswirori tattalin tattara tattauna tattaunawa tattaunawar tauraro tawaga
tawagar tawagarku tawagarsa tawagarsu tawagogi tawagogin tawagoginku tayi tayin taƙaice taƙaita taƙaitawa taƙaitawar taɓa taɓawa tebur teburin tes tilas tiren
toka token toshe toshewa toshewar toshewarsu tsabta tsaftace tsaftacewa tsaftatacce tsai tsakanin tsakaninsu tsallaka tsallakawa tsallake tsammanin tsara
tsare-tsare tsare-tsaren tsare-tsarenku tsari tsarin tsarinsu tsarinta tsaro tsawo tsawon tsawonsa tsaya tsayar tsayarwa tsayawa tsaye tsinke-tsinke tsiraici
tsofaffin tsoho tsohon tsohuwar tsoratarwa tsufa tubali tukuna tukunna tun tuna tunani tunatarwa tuni tuntuɓa tura turawa turo tuta tutar uku ukunsa umarni
umarnin umarninsu uwar wa waccan wacce wace wadda waje wajen wakilin wakilina wallafa wallafawa wallafe wallafu wancan wanda wane wani wannan wanne warware wasu
watan watanni watsa watsar waya wayar wayarku wayarsa wayarsu waye wayoyi wayoyin wayoyina wayoyinku wayoyinsu waƙoƙi waɗanda waɗannan waɗanne wuce wucewa wurare
wuri wurin wurinsa wurinta wuyar xlsx ya yadda yakan yake yan yana yanar yanka yanke yanki yanzu yarda yaro yasa yatsa yatsanku yatsu yau yaushe yawa yawan
yawanci yawancin yawansu yaya yayin yi yin yiwu yiwuwa za zabura zagaya zai zali zama zaman zame zana zane zanen zanenku zango zaran zarar zauna zaɓa zaɓar
zaɓarsa zaɓe zaɓi zaɓin zaɓinku zaɓinsa zaɓuɓɓuka zaɓuɓɓukansa zip zo zobe zubo zuciya zuma zunubi zuwa ƙa'idodi ƙa'idojin ƙabilarsu ƙamus ƙamusai ƙamusan
ƙananan ƙanƙanta ƙara ƙaramar ƙaramin ƙarancin ƙarar ƙararraki ƙararrawa ƙararsa ƙarawa ƙare ƙarewa ƙarfafa ƙari ƙarin ƙarshe ƙarshen ƙaru ƙaruwa ƙarƙashin
ƙarƙashinsa ƙarƙashinsu ƙarƙashinta ƙasa ƙasan ƙasansa ƙasanta ƙasar ƙasarsa ƙasarsu ƙasashe ƙauye ƙayyade ƙi ƙidaya ƙididdigar ƙimomin ƙin ƙirga ƙirƙira
ƙirƙirar ƙirƙiri ƙiyayya ƙoƙari ƙungiya ƙungiyar ƙungiyarka ƙungiyarku ƙungiyarsa ƙungiyarsu ƙungiyoyi ƙungiyoyin ƙungiyoyinku ƙungiyoyinmu ƙunsa ƙunsar ƙuri'u
ƙwace ƙwaƙwalwa ƙyale ɓace ɓangare ɓangare-ɓangare ɓangaren ɓangarori ɓangarorin ɓangarorinku ɓangarorinsa ɓatar ɓoye ɗaga ɗakin ɗan ɗari ɗauka ɗaukar ɗauke
ɗauki ɗauko ɗaya ɗayan ɗayansu ɗigo ɗigo-ɗigo ɗigogi ɗigogin ɗigon ɗin ɗina ɗinka ɗinku ɗinsu ɗinta ɗora ɗorawa ɗorawarsa
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['ar'] from regexp_split_to_table(btrim($w$
آخر آخران آخرها آخرون آخرين آلة آمن آمنان آمنة آمنًا آيات آياتك آياته آياتها آية آيةً آيتان آيته آيفون أبدًا أبطأ أبقاه أبقى أبقِ أبقِه أبقِها أبقِهما أبكر أبلغ
أثناء أثناءها أثّر أجاب أجابوا أجب أجبنا أجدادنا أجريته أجزاء أجزاءك أجزاءه أجزاءً أجزاؤك أجزاؤه أجزائك أجل أجلهم أجهزتهم أحد أحدث أحدها أحدهم أحدهما أحدًا أحرزه
أحرف أخبر أخبرنا أخذت أخذه أخرى أخريان أخريين أخرِج أخرِجه أخضر أخفِ أخفِه أخيرًا أداة أدخل أدخلته أدخله أدخِل أدلة أدلته أدناه أدوات أدوار أدواره أذونات أربعة
أردت أرسل أرسلت أرسلتها أرسلتَ أرسلنا أرسلناه أرسله أرسلها أرشفة أرشفه أرقام أزاله أزالها أزرار أزرق أزل أزلته أزلني أزله أسئلة أسئلته أسئلتها أسابيع أسبوع
أسبوعان أسبوعين أسبوعًا أستطيع أسرع أسفار أسفاره أسفارًا أسفل أسفله أسفلها أسكب أسمائها أسند أشخاص أشخاصها أشخاصًا أشهر أصبح أصبحت أصحابه أصحاح أصحاحات أصحاحاته
أصحاحان أصحاحين أصحاحًا أصغر أصل أصلي أصلية أصليين أصليًا أصوات أضافته أضافه أضافها أضافوه أضف أضفته أضفه أضفها أطفئ أطول أظهر أظهره أعد أعدّ أعدّه أعرف أعرفها
أعضاء أعضاؤك أعضاؤها أعضائها أعطنا أعطه أعطها أعطِ أعطِه أعلاه أعلى أعمال أعِد أغلق أغمق أفراد أفرغ أفضل أفلام أفلت أقدم أقدمها أقدمهما أقرب أقسام أقسامك أقسامه
أقصاه أقل أكبر أكثر أكمل أكملها أكّد ألا ألغِ ألغِه ألقِ أما أماكن أمامك أمامه أمان أمر أمران أمره أمرين أمرًا أمس أمور أن أنا أنت أنجز أنجزت أنجزتها أنجزه
أندرويد أنشأ أنشأت أنشأها أنشئ أنظمة أنك أنه أنها أنهى أنهِ أنهِها أنواع أنواعك أهمية أو أوصت أوصِ أوقف أوقفت أوقفته أوقفه أوقفها أول أولاً أولى أولًا أي أيام
أيضًا أيقونة أين أينما أيها أيهما أيًا أيًّا أيّ أيّها أُبقي أُجريت أُجيب أُجيبت أُخذ أُخرجت أُرسل أُرسلت أُزيل أُزيلت أُضيف أُضيفت أُعيد أُعِدّ أُغلق أُنجز
أُنشئت أُوقفت إبقاء إبلاغ إجابات إجاباتك إجاباتها إجاباتهم إجابة إجابتان إجابتك إجابته إجابتهم إجابتي إجراء إجراؤها إجمالًا إحداها إحدى إحضار إحضارها إخفاء
إخفاؤه إخفاؤها إخفائها إدارة إدارته إدخال إدخالات إدخالان إدخالًا إذا إذن إذنان إذنه إذنًا إرسال إرساله إرسالها إرشادات إزالة إزالته إزالتها إسناد إشعار إصبعك
إصدار إصدارات إصداراتك إصداراته إصداراتهم إصداران إصداره إصدارًا إصلاحات إصلاحه إصلاحها إصلاحهما إضافة إضافته إضافتها إطار إظهارها إعادة إعادته إعادتها إعاقتهم
إعداد إعدادات إعطاء إعطاؤه إعطائه إعلانات إغلاق إغلاقه إكمال إلا إلغاء إلكتروني إلكترونيًا إلى إليك إلينا إليه إليها إليهم إن إنترنت إنجاز إنجليزية إنشاء إنشاؤه
إنه إنها إنهاء إياه إياها إيذاء إيصال إيقاف إيقافه إيقافها ابحث ابدأ ابقَ اتباع اترك اتركه اتركها اتصال اتصالك اتصل اثنان اثنتان اثنين اجتاز اجتياز اجتيازها اجعل
اجعله احتساب احتفاظك احتفظ احتفظا احتفظت احتفظنا احتياطية احتياطيتين احذف احصل احظر احظره احفظ احفظه احفظها احكِه اختارته اختر اختراق اخترت اخترته اخترتها اخترتَ
اختره اخترهم اختفى اختلفتا اختيار اختيارات اختياراته اختيارك اختياره اختياري اختيارًا اختير ادرس ادعُ ادمج ادمجه اذكر اذهب اربط اربطها ارجع ارسم ارسمه ارفض ارفضه
ارفع ارفعه ارفعها اسأل استأنفت استبعاد استبعدتَ استبعدها استخدام استخدامه استخدم استخدمته استخدمتها استخدمه استخدمها استطاع استعادة استعادتها استعد استعدها
استعِدها استغرقت استفهام استكشاف استكشف استلام استماع استمع استمعت استمعوا استورد استوردها استيراد استُؤنف استُبدلت استُبعدت استُخدم استُخدمت استُنفد اسحب اسحبه
اسم اسمح اسمع اسمك اسمه اسمها اسمي اسمًا اشرح اصطناعي اصنع اضبط اضغط اطبع اطبعه اطلب اطمئن اطّلع اعثر اعرض اعرضه اعرضها اعرف اعمل اعمله افتح افتحه افتحها افحص
افعل اقبل اقبله اقتبسته اقتراح اقترح اقتُبس اقرأ اقرأه اكتب اكتبه اكتبها اكتمل اكتملت الآخر الآخرين الآلة الآن الآيات الآية الآيتين الأثناء الأجزاء الأجهزة
الأحدث الأحمر الأخرى الأخضر الأخير الأخيرة الأدلة الأدوار الأذونات الأربعة الأرجح الأرضية الأرقام الأزرق الأسئلة الأسبوع الأسطر الأسفار الأسفل الأسماء الأشخاص
الأشرطة الأشياء الأصحاح الأصحاحات الأصلي الأطول الأعضاء الأعلى الأعمدة الأغاني الأغمق الأفتح الأفضل الأفكار الأقدم الأقران الأقرب الأقسام الأقصى الأقل الأكثر
الأمام الأمثال الأمر الأمهرية الأمور الأناجيل الأنواع الأوقات الأول الأولى الأيام الأيقونة الإبلاغ الإجابات الإجابة الإجمالي الإدارة الإدخال الإدراج الإذن
الإرسال الإرهاب الإزالة الإسبانية الإشعار الإشعارات الإصحاح الإصدار الإصدارات الإضافة الإضرار الإعداد الإعدادات الإلزامية الإلكتروني الإنترنت الإنجليزية
الإندونيسية الإنشاء الإنهاء الإيقاف الابن الاتجاهين الاتصال الاثنتين الاثنين الاحتفاظ الاحتياطي الاحتياطية الاختبار الاختيار الاختيارات الاستخدام الاستعادة
الاستفهام الاستماع الاستيراد الاسم الانتباه الانتظار الانتقال الانضمام البئر الباقي الباهت البحث البدء البداية البرتغالية البرتقالي البريد البطارية البطاقة
البقاء البلاغ البلاغات البلد البلدان البنغالية البنفسجي البنية البورمية البيانات البياني التأخر التأكيد التاريخ التاريخية التاريخين التاغالوغية التالي التالية
التايلاندية التبويب التثبيت التجربة التحديث التحديثات التحديد التحقق التحميل التخزين التخلّص التخمين التراجع التراخيص الترانيم الترتيب الترجمات الترجمة الترحيب
الترخيص الترقيم التسجيل التسجيلات التسمية التشخيص التشغيل التصحيح التصدير التصديق التصريح التصفية التصويت التطبيق التعديل التعليقات التغطية التغيير التغييرات
التفاصيل التقارير التقدم التقدّم التقرير التقسيم التلقائية التمييز التنبيهات التنزيل التنزيلات التنظيف التنظيم التنقل التوثيق التوجيهات التوصية التوقف التوقيت
التوقيتات التي الثالث الثالثة الثاني الثانية الثقافة الثلاث الثلاثة الثواني الجانب الجانبين الجاهزة الجدول الجديد الجديدة الجرس الجزء الجزأين الجلسة الجمع الجميع
الجنسي الجنسية الجهاز الجهة الجواب الجوّال الجيد الحادية الحاسبة الحاشية الحالة الحالي الحالية الحجم الحديثة الحذف الحساب الحسابات الحصول الحضور الحظر الحفظ
الحقل الحقوق الحقول الحقيقية الحكم الحلقة الحين الخادم الخارج الخارجية الخاص الخاصة الخامس الخرائط الخروج الخريطة الخصوصية الخضراء الخط الخطأ الخطة الخطوات
الخطوة الخطوط الخطية الخلفية الخيارات الدائرة الدخول الدراسة الدروس الدعوة الدقائق الدقة الدليل الدور الدوّارة الذاكرة الذي الذين الرئيسي الرئيسية الرابط الرابع
الرابعة الرب الربط الرد الردود الرسائل الرسالة الرسل الرسم الرفض الرفع الرقم الرمادي الرمادية الرمز الرمزين الرموز الروابط الزائد الزر الزرقاء الزملاء الزميل
السؤال السؤالين السابق السابقة الساعة السبب الست الستة السجل السحابة السرد السرعة السري السطر السفر السلامة السلة السلطات السماح السنة السهل السهم السواحيلية
السياسة الشائعة الشاشة الشبكة الشحن الشخص الشخصية الشرح الشروط الشريط الشكل الشهر الشيء الشيوخ الصح الصحيح الصحيحة الصحيحين الصعب الصغيرة الصف الصفحات الصفحة
الصفوف الصق الصقه الصلاحية الصمت الصوت الصوتي الصوتية الصور الصورة الصورتان الصورتين الصياغة الصيغة الصينية الضال الضجيج الضغط الضغطة الطباعة الطرق الطريق
الطريقة الطلب الطلبات الطويلة العالم العام العامة العبارة العثور العدد العربية العرض العريضة العضو العكسية العلامات العلامة العلم العمل العمليات العمود العناصر
العناوين العنصر العنف العنوان العهد العهدين العودة العين العُري الغد الغرض الـ الفاحص الفاحصون الفارغ الفاصل الفتح الفترة الفترتين الفجوة الفحص الفحوصات الفرق
الفريق الفقرات الفهم الفيديو الفيديوهات الفيديوين القائمة القادمة القالب القاموس القانون القبول القديم القديمة القراء القراءة القريب القريبة القريبين القرّاء
القسم القسمين القصة القصص القصير القفل القليلة القناة القوائم القواعد القوالب القواميس القول القياسي القيام القيم الكامل الكاملة الكاميرا الكتاب الكتابة الكتابي
الكتب الكراهية الكرة الكل الكلام الكلمات الكلمة الكلمتين الكنيسة الكهرمانية اللاحقة اللحظة اللذان اللذين اللغات اللغة اللغتان اللغتين اللون المؤرشفة المؤرَّخ
المؤسسة المؤقت المادة الماسح المالك المباشرة المبدئية المبرمج المبني المتابعة المتاحة المتبقية المتجر المتحدثون المترجم المترجمون المترجمين المتروكة المتصفح
المتقاربة المتقطعة المتّقد المثال المجاورة المجتمع المجتمعي المجلد المجلدات المجموع المجموعات المجموعة المحادثة المحاولة المحتوى المحدد المحدّدة المحطات
المحظورون المحفوظة المحلي المحلية المحليون المحيطة المختار المختارة المخصص المخطط المذكور المرات المراجع المراجعات المراجعة المراجعون المراجعين المراد المربع
المربعات المرة المرجع المرجعي المرجعية المرحلة المرسلة المرفقة المرفوع المرفوعة المرقّمة المرور المزامنة المزامير المزمور المزمورين المزيد المسؤولون المسؤولين
المساحة المسار المسارات المساعد المساعدة المستجدات المستخدمة المستشار المستشارين المستقبل المستقيم المستلمة المستمع المستمعون المستمعين المستوى المستويات المسجلة
المسجَّل المسجّل المسجّلة المسرد المسودات المسودة المسيرة المشاركة المشاريع المشتركة المشكلات المشكلة المصادقة المصدر المصطلح المصطلحات المطابقات المطابقة
المطلوب المطلوبة المطوّل المظلّل المعاينة المعتاد المعتادة المعتمدة المعرّف المعلومات المعنى المفتاح المفتوح المفتوحة المفرغ المفكرة المقابل المقابلة المقاطع
المقالات المقالة المقتبس المقترحة المقدس المقدَّمة المقطع المقطعان المقطعين المقفلة المقياس المكان المكتبة المكتمل المكتملة المكتوبة المكوّن الملاحظات الملاحظة
الملاحظتين الملف الملفات الملوّنة الممكن الممكنة المملوء المنتظرين المنزّلة المنسق المنشورة المنظمات المنظمة المهمة المهملات المواد المواضع الموافقة الموجود
الموجودة الموصى الموضع الموضّحة الموعد الموقع الموقوف الميدان الميداني الميكروفون المُزالة المُستخدم المُسجَّل المُسجَّلة المُشاهِد المُقدَّمة المُنظَّف
المُوقَّتة النار الناس الناشر النافذة النتيجة النجمة النسخ النسخة النشاط النشر النص النصف النصية النظر النظرة النفس النقاط النقطة النمط النموذج النهائي النهائية
النهاية النهر النوع النيبالية الهاتف الهاتفان الهاتفين الهدف الهندية الهواتف الهوسا الواحد الوارد الوثوق الوحيد الوحيدة الوراء الوسائط الوصف الوصول الوقت الويب
اليسار اليمين اليوم اليومين امتداده امسح امسحه امسحها املأ امنح انتباه انتباهك انتبه انتظار انتظر انتقل انتهاء انتهت انتهى انتهيت انتهِ انخفاض انسخ انسخه انسخها
انشر انشره انشرها انضم انضمام انضمامه انضممت انضموا انطفأ انطق انظر انفتاحًا انقر انقطع انقل انقله بآياته بآياتها بأرقام بأس بأشخاص بأشخاصها بأصحابها بأصحابهما
بأصواتهم بأقسام بأقصى بأكثر بأمان بأنك بأول بأي بإجاباتك بإزالة بإشعارات بإصدار بإصدارات بإصداره بإعداد بإمكان بإمكانك بإنشاء باتصال باختصار باختيار باختياراتك
باستخدام باسم باسمك باسمه باقي بالآية بالأجزاء بالأرقام بالأزرار بالأماكن بالأمرين بالإجابة بالإصدار بالإضافة بالإنترنت بالإنجليزية بالاثنين بالاسم بالانتظار
بالانضمام بالبريد بالتاريخ بالتثبيت بالترتيب بالترخيص بالترقيم بالتسجيل بالتعديل بالتفصيل بالجديد بالجزء بالحجم بالحساب بالخدمة بالخطة بالخطوات بالدخول بالدعوات
بالدور بالسفر بالشاحن بالشبكة بالشروط بالصوت بالصور بالطريقة بالطريقتين بالعثور بالعمل بالفترة بالفريق بالفعل بالقائمة بالقالب بالقواعد بالكامل بالكتابة بالكلمات
بالكلمة باللغات باللغة باللغتين بالمثل بالمحاولة بالمرجع بالمصدر بالمفتاح بالمقاطع بالملف بالنسبة بالنسخة بالنقاط بالنيبالية بالهاتف بانتظار بانضمام ببريدك ببناء
بتخطّي بترتيب بترجمة بترخيص بتركها بتسجيل بتسجيلاتها بتطبيق بتعديلات بتقدّم بتنزيل بتوقيتاته بتوقيتاتها بتوقيتاتهما بثلاث بجانب بجانبه بجانبهم بجزء بجميع بجوار
بحالة بحثًا بحجمه بحسب بخط بخطوات بخطوة بدء بدءًا بدأ بدأت بدا بدائل بداخله بداخلها بداية بدايته بدايتها بدخول بدعوة بدعوتك بدعوتهم بدل بدلا بدلاً بدلًا بدور
بدون بدونه بذلك برؤية برابطها برتقالية برقم برمز برمزها برنامج بريد بريدك بريده بريدًا بسبب بسماعه بسيطة بشأن بشأنها بشبكة بشخص بشكل بشهر بشيء بصاحبه بصمته
بصمتها بصمتهما بصوت بصوتك بصورة بضع بضعة بضمّ بطاقات بطاقة بطاقتها بطرق بطريقة بطريقتك بطريقته بطفل بعد بعدة بعده بعدها بعدُ بعض بعضها بعضهم بعضًا بعمل بعناوينها
بعودتك بعيد بعيدين بعيدًا بـ بفحوصاته بفعل بفعله بقائمة بقائمته بقالب بقالبها بقدر بقواعدك بقي بقية بقيت بك بكاميرته بكتابة بكل بكلمات بكلماتك بكلماته بكلماتهم
بكلمة بكلمتها بكليهما بل بلا بلاغ بلاغات بلاغان بلاغك بلاغًا بلد بلدان بلدها بلدًا بلغات بلغاتها بلغة بلغتك بلغتها بلغتهم بلغتين بما بمجرد بمجموعة بمساعدة
بمسودتك بمعدّل بمقطع بمقطعين بمن بمنظمتك بموقع بناءً بنسخته بنص بنظام بنعم بنفسجي بنفسك بنفسه بنفسها بنفسي بنوع بنية به بها بهاتف بهاتفه بهدفها بهذا بهذه بهم
بهما بهواتفهم بواحدة بواسطة بوتيرة بيانات بياناتك بياناته بيعه بين بينما بينها بينهما بيوم بُنيت تأتي تأخذ تأخذه تأكد تأكيد تأييدًا تابع تابِع تاريخ تالف تالفة
تالفتان تاليًا تالٍ تبحث تبدأ تبدو تبديل تبعه تبقى تبقي تبقيه تبنيه تبويب تبيّن تتأخر تتابع تتابعه تتبادل تتبع تتبّع تتخطى تتذكره تترابط تترجم تترجمه تترك تتركها
تتسع تتشارك تتصل تتطابق تتغير تتغيّر تتقدم تتقدّم تتكلم تتكوّن تتم تتنازل تتواصل تتوفر تتوقع تتوقف تتولّى تتيح تثبيت تثبّت تجاهل تجاهلها تجاوز تجتز تجد تجده
تجدها تجديد تجربة تجربتها تجري تجريبي تجعل تجعلهما تجميع تجهيز تجهّز تجوّل تجيب تحت تحتاج تحتاجك تحتاجه تحتاجها تحتفظ تحته تحتها تحتوي تحتويه تحدث تحدثوا تحدد
تحددها تحديث تحديثات تحديثاتك تحديثاته تحديثاتهم تحديثًا تحديد تحدّث تحدّد تحذفه تحذير تحريكه تحصل تحصي تحظره تحفظ تحفظه تحفظها تحقق تحققت تحقّق تحل تحمله تحملها
تحميل تحميلها تحوّل تختار تختاره تختارها تختر تختره تخترها تختفي تختلف تختلفان تخص تخصه تخصّه تخطي تخطيه تخطَّ تخطّي تخطّيه تخفيه تخلط تخلّص تدخل تدرس تدعو تدعوه
تدعوهم تدل تدور تديره تذكر تذكران تذكرها تذكيرًا تذكّره تذهب تراجع تراجعت تراجعها تراخيصها تراكمي ترانيم تراه تراها تراهم تربط تربطه ترتبط ترتيب ترتيبها ترجمات
ترجماتك ترجماتها ترجماتي ترجمة ترجمتان ترجمتك ترجمته ترجمتي ترجمتين ترخيص ترخيصه ترخيصًا ترد ترسل ترسله ترسم ترفضه ترفع ترفعه ترقيم ترقيمه ترقيمها ترقيمًا ترقّم
تركت تركته تركه تركها ترى تريد تريدها تزال تزيل تسافر تستحق تستخدم تستخدمه تستخدمها تستخدمهما تستطع تستطيع تستغرق تستقر تستمر تستمع تسجل تسجله تسجيل تسجيلات
تسجيلاتك تسجيلاته تسجيلاتها تسجيلاتهم تسجيلاتهما تسجيلان تسجيلاً تسجيلك تسجيله تسجيلها تسجيلين تسجيلًا تسجّل تسجّله تسجّلها تسجّلوا تسليمه تسمح تسمع تسمعه تسمية
تسميته تسميتها تسمّي تسمّيه تسير تسيران تشاء تشارك تشاركه تشاركها تشاهد تشرحها تشغيل تشغيله تشغّله تصاعديًا تصبح تصبحا تصبحون تصدير تصديرها تصرفاته تصفية تصل
تصله تصنع تصنعه تصنعها تضع تضعها تضغط تضف تضفك تضمينها تضمّنها تضيع تضيف تضيفه تضيفها تطابق تطبيق تطبيقك تطبيقه تطلب تطلبه تظن تظهر تظهران تظهرها تعد تعديل
تعديلات تعديلاتك تعديلاتهم تعديله تعديلها تعذّر تعذّرت تعرض تعرضه تعرفه تعرفها تعرفهم تعطي تعطينا تعطيه تعطيها تعطّل تعليق تعليقات تعليقاتك تعليقاتهم تعليقًا
تعليمات تعمل تعملها تعني تعنيه تعود تعيد تعيين تغادر تغطية تغلق تغلقه تغيير تغييرات تغييراتك تغييراته تغييراتها تغييران تغييراهما تغييره تغييرها تغييرًا تغيّر
تغيّرت تغيّرها تفتح تفتحه تفسير تفعل تفعله تفعيل تقابلها تقارير تقبلك تقبله تقترح تقدم تقدمت تقدمه تقديم تقديمه تقدّم تقدّمه تقدّمها تقدّمًا تقرأ تقرر تقرير
تقريرها تقريرًا تقسيم تقسيمه تقسيمها تقسيمهما تقسّم تقف تقنية تقود تقول تقوله تقولها تقوم تقييمه تكتب تكتبه تكتبها تكتمل تكرر تكفي تكلم تكملة تكن تكون تكونان
تلاحظ تلتقون تلتقيان تلغي تلقاء تلقائية تلقائيًا تلك تلو تم تمت تمثل تمرير تمرّ تمضي تملكها تمييز تميّزه تمّت تنازل تنازليًا تناسب تناسبك تنبيه تنتجه تنتظر
تنتظرك تنتظرها تنتقل تنتقلان تنتهي تنجح تنجز تنزيل تنزيلات تنزيلاته تنزيلك تنزيله تنزيلها تنزيلهما تنزّل تنزّله تنسخه تنشر تنشره تنشرها تنضم تنطبق تنظر تنظيف
تنفعك تنقر تنقص تنقله تهدف تهديد تواصل توافق توجد توجيهاتهم توصي توصيات توصيل توضح توضع توفر توقف توقفت توقفه توقفوا توقيت توقيتات توقيتاتك توقّف تُبنَ تُترك
تُجب تُجمع تُجهَّز تُحتسب تُحدَّث تُحدِّث تُحذف تُحسب تُحفظ تُحمَّل تُختر تُدرج تُرتَّب تُرجم تُرسل تُرسلان تُرسَل تُرفع تُرك تُركا تُركت تُزل تُستخدم تُستعاد
تُستعادا تُسجَّل تُسمّى تُشارَك تُشغَّل تُشغّل تُصنع تُضاف تُضف تُضَف تُطلب تُظهر تُظهره تُظهرها تُعد تُعدّ تُعدّه تُعرض تُعمل تُعِدّ تُعِدّها تُغلق تُفتح تُفتحا
تُفحص تُفعَّل تُقال تُقبل تُقدَّم تُقرأ تُقسَّم تُقفل تُكتب تُكمل تُمسح تُملآ تُملأ تُميَّز تُنزَّل تُنشر تُنهيه ث ثالثًا ثانية ثانيًا ثبّت ثقافية ثلاث ثلاثة ثم
ثمانية ثوانٍ ج جئت جاء جاءت جارية جارٍ جانباً جانبها جانبًا جاهز جاهزة جاهزًا جداول جدد جدول جدولا جديد جديدة جديدًا جدًا جرّب جرّبه جزء جزءان جزءاً جزءًا جزآن
جزأك جزأين جلب جلبه جلستك جمع جملة جملتين جميع جميعها جنسهم جنسي جنسيتهم جهاز جهازك جهازه جهّز جهّزها جوابه جوابًا جولة جيد جيدة جيدًا جُرّب حاجة حاسبة حاسوب
حاسوبك حاسوبًا حافتيه حال حالة حالتها حاليًا حان حاول حتى حجم حجمها حد حداثة حدث حدثت حدد حدوثها حديثة حدِّث حدّث حدّثه حدّثها حدّد حدّده حدّدها حذف حذفه حر حرف
حرفين حروف حساب حسابات حسابك حسابه حسابي حسابًا حسب حسنًا حصل حصلت حصلتا حظر حظرت حظرته حظرتهم حظره حظرهم حفظ حفظته حفظتها حفظه حفظها حق حقل حقلًا حقوق حقوقك
حقوقه حقول حقولها حقيقية حكمًا حمراء حواشي حوالي حول حولها حيث حيثما حين حُدّث حُذف حُذفت حُسم حُفظ حُفظت خادم خادمه خادمها خارج خارجه خارجية خارطة خاص خاصان
خاصة خاصًا خاطئ خاطئة خاطئًا خانات خانة خانتان خدمات خدمة خذ خرائط خرج خرجت خروج خروجك خريطة خريطتها خضراء خط خطأ خطوات خطواتك خطواته خطواتها خطوة خطوتان خطوتها
خطوتين خلال خلفية خمس خمسة خيار خيارات خياراته دائرة دائم دائمًا داخل داخله داعي دام دامت دخلت دخول دخولك دراسة دراستها دراسي دراسية دراسيين دراسيًا درج درس
درسًا دروس دع دعاك دعه دعهم دعوة دعوتك دعوته دعوتهم دقائق دقيق دقيقة دقيقتان دقيقتين دليل دليلا دليلان دليلك دليلًا دمج دور دوران دورك دوره دورها دورهم دورًا دون
دونه دوّارة دينهم دُمج ذاكرة ذكاء ذكر ذلك ذهبت رأيت رأيتها رأيك رؤية رؤيته رؤيتها رئيسية رئيسيتان رابط رابطه رابطها رابطًا راجع راجعه راجِعه راسل راعيّ راعٍ رب
ربط ربطه ربطها ربما رتّب رجوع رد ردك ردود ردًا ردًّا ردّ ردّان ردّك ردّهم رسائل رسالة رسالتك رسم رسمي رسمًا رفض رفضت رفضك رفضه رفضها رفضهما رفع رفعت رفعه رفعها
رقم رقمًا رمادي رمز رمزك رمزه رمزها رمزهم رمزين رمزًا رموز روابط روابطها روجعت روحي رُبطت رُفض رُفع رُفعت رُقِّم رُقِّمت رُقّمت زائد زال زالا زالت زالوا زامن
زاويته زر زملاء زملائك زملائهم زميل زميلك زيارة سآخذ سأختار سأراجعه سأعمل سألوا سؤال سؤالان سؤالك سؤالين سؤالًا سابق سابقة سابقًا ساعات ساعة ساعتا ساعتين ساعد
ساعدته ساعده ساعدونا سبب سببك ست ستبقى ستة ستتابع ستترجم ستتطابق ستتغير ستتغيّر ستتوقف ستجد ستحاول ستحتاج ستحصل ستدخل ستذهب ستراه سترفعها سترفعهما سترى ستساعد
ستسجّل ستصنع ستضغط ستطابق ستطلبه ستظهر ستعرف ستعطيه ستعمل ستقوله ستكون ستنضم ستُحمَّل ستُرسَل ستُضاف ستُفتح ستُفحص سجل سجلها سجّل سجّلت سجّلتا سجّلته سجّلتها
سجّلتهما سجّله سجّلها سحابة سحب سحبه سرد سرده سرعة سريع سرًا سطر سفر سفران سفرين سفرًا سلة سلته سلوكه سليمًا سماع سماعك سماعه سماعها سمحت سمعوه سمعوها سمِّ
سمِّها سمّيته سنة سنضيف سهلة سيأتي سياسة سياقها سيبدأ سيبقى سيتابع سيترجمه سيترجمونه سيتمكن سيجد سيجده سيجرونه سيجرونها سيجيب سيجيبون سيحاول سيحصل سيذهب سيراجع
سيراه سيرفعه سيرون سيرونه سيرى سيساعد سيساعدك سيساعدهم سيستلم سيسجلون سيسجّلها سيسجّلون سيسمعه سيسمعها سيسمعونه سيصل سيطلب سيعمل سيعملون سيفتحها سيفعلون سيفعلونه
سيقولونها سيقومون سيكونون سيلزمك سينتظر سينضم سيُحذف سيُحفظ سيُرسل سيُرسَل سيُرفع سيُزال سيُسجَّل سيُشغَّل سيُظهر سيُعثر سيُفحص سيُقسَّم سُجِّل سُجّل سُجّلا
سُجّلت سُرق سُلِّم سُلِّمت سُمعت سِفر سِفْر شارك شاركته شاركه شارِكه شاشة شاشتك شاشتها شاشتهم شاهد شبكة شبكتك شبه شخص شخصان شخصين شخصًا شرح شرط شروط شريحة شريط
شريطها شغّل شغّله شكرًا شكل شهرًا شيء شيئًا شُرح شُغّل شُغّلت صاحب صاحبه صار صارت صالحة صح صحتها صحيح صحيحًا صحّح صحّحه صدرت صديق صدّر صعب صعبة صغير صغيرة صغّره
صف صفحات صفحاتها صفحة صفحتان صفحته صفحتها صفوف صلاحيات صلاحية صمت صندوق صنع صنعته صنعتها صنعه صنعها صنعهما صنعوه صوت صوتك صوته صوتها صوتي صوتيان صوتية صوتيًا
صوتًا صور صورة صورةً صورتان صورتك صورتها صورتي صورتين صورها صورًا صيغ صيغة صُنع صُنعا صُنعت صِل صِله ضاع ضاعا ضاعت ضبط ضبطه ضجيج ضجيجًا ضروري ضروريًا ضع ضعه ضعها
ضغطة ضغطت ضمن ضمّ ضمّك ضمّنته ضمّه ضُمّ طبيعي طبيعيًا طرحت طرق طرقًا طريقة طريقتك طلب طلبات طلباتك طلبت طلبته طلبك طلبه طلبوا طويل طويلة طويلًا طُلب طُلبت ظاهر
ظاهرة ظهر ظهرت ظهوره ع عائلة عاجل عاد عادةً عادت عادية عاديًا عالق عالقان عالقة عالقًا عالٍ عام عامة عبر عد عدا عدة عدد عددها عدّل عدّله عدّلها عرض عرضه عرضها
عرضهما عريض عريضة عشر عشرة عضو عضوان عضوًا عكسية علاقة علامات علامة علم علنًا على عليك عليه عليها عليهم عليهما علّق عما عمرك عمل عملت عملك عملنا عمله عملها عملهم
عملي عمليات عملًا عمود عمودًا عن عناصر عناصرك عناوين عند عندما عندها عنصر عنصران عنصرين عنصرًا عنف عنك عنه عنها عنهم عنوان عنوانك عنوانه عنوانها عنوانًا عودة
عودتك عيّن عيّنات عيّنتها عُثر عُد عُمل عِرقهم غادرت غالبًا غدًا غرض غطّت غير غيرت غيرك غيره غيرها غيغابايت غيّر غيّرته غيّره غيّرها غُيّر غُيّرا غُيّرت فأضفه
فأنشئ فأوقف فأُزيل فأُزيلا فأُزيلت فإذا فإن فإنه فإنها فائدة فابحث فابدأ فاذكر فارجع فارغ فارغة فارغتان فارغًا فارفضه فاسأل فاستخدم فاستمر فاستُبعد فاستُبعدا
فاستُبعدت فاضغط فاطلب فافتح فالملف فالملفات فتجاهل فتح فتحة فتحتها فتحه فتحها فترة فتشارك فتصبح فتظهر فحص فحصان فحصك فحصه فحصها فحصًا فحوصات فحوصاتك فحوصاته
فحوصاتها فرق فرقك فرقنا فرقها فريق فريقك فريقه فريقها فريقًا فسيرفضه فسيضيع فشل فصاعدًا فضلك فضلكم فعل فعله فعلها فعّل فعّلت فعّلته فعّلتها فعّله فعّلها فقاعة
فقد فقرة فقرتها فقط فكرة فكّ فكّها فلا فهمت فهمته فهمه فهموه فهناك فوتوغرافية فور فورًا فوق فوقه في فيتحقق فيديو فيديوهات فيسمعه فيصل فيكتب فيلم فيلمًا فيه فيها
فيهما فيُختار فيُنزّل فُتح فُتحت فُحص فُقد فُقدت فُكّت ق قائد قائمة قائمةً قائمتك قائمتها قابلًا قادة قادمًا قارنهما قال قالب قالبان قالبك قالبها قالبًا قالت
قالته قاله قالوه قام قاموس قاموسين قاموسًا قانوني قبل قبلته قبله قبلها قبلهما قبول قبوله قد قدر قدمًا قديم قديمة قديمًا قدّم قدّمتها قراءة قراءته قراءتها قرب قرص
قريب قريبة قريبون قريبين قريبًا قرية قرّب قرّر قسم قسمان قسمة قسمه قسمين قسمًا قسّم قسّمه قص قصة قصد قصص قصير قصيرة قصيرًا قطع قطعة قطعةً قطعتان قفل قل قلته قلتَ
قله قلها قليل قليلة قليلًا قم قمت قواعد قوالب قواميس قول قوله قيد قيل قيلت قيم قُدّم قُدّمت قُرئت قُصّ قُل قُلها كآلة كأجزاء كأحدث كأرقام كإجابتك كإصدار كابل
كاسم كافية كالتنّور كالمعتاد كالمنظمة كامل كاملة كاملًا كاميرا كان كانا كانت كانتا كانوا كبداية كبرت كبير كبيرة كتاب كتابة كتب كتبته كتبتها كتبه كتبوا كتحديث
كتوصية كثير كثيرة كثيرًا كجدول كجزء كدليل كرابط كسبب كشخص كعنصر كغير كـ كل كلاهما كلغة كلما كلمات كلماتك كلماتنا كلماته كلماتها كلمة كلمتا كلمتان كلمتك كلمتهم
كله كلها كلٌّ كم كما كمترجم كمجموعة كمسار كمسودة كمشاهد كمكتملة كملاحظة كملف كملفات كنت كنسخة كنص كنيسة كيف كيفية كيلوبايت كُتب لآيته لأحد لأحدث لأدلة لأسئلة
لأشخاص لأصحابه لأصحاح لأصحاحين لأعضاء لأعلى لأن لأنك لأنه لأي لأيٍّ لإثبات لإحضار لإحضارها لإخبار لإخراجها لإخفاء لإخفائه لإخفائها لإدخال لإرسال لإرساله لإرسالها
لإزالة لإزالته لإزالتهما لإصدار لإصلاحه لإضافة لإضافته لإضافتها لإظهار لإظهاره لإظهارها لإعادة لإعادتها لإعداده لإعطاء لإكمال لإلغاء لإنشاء لإنهاء لإيقافه لا
لاحظت لاحظته لاحقة لاحقًا لاختيار لاستبعاده لاستخدام لاستخدامها لبريدك لبضعة لبعض لتأخذ لتأخذه لتأكيد لتبدأ لتبقى لتبلّغ لتتابع لتتحقق لتتذكره لتتصفحه لتتم
لتتمكن لتتوقف لتتولّاه لتجد لتجده لتجديده لتجعله لتجهيزه لتجيب لتحاول لتحتفظ لتحديده لتحدّثها لتحذف لتحريكه لتحصل لتحظر لتحفظ لتحميل لتخبر لتختار لتختاره لتدعو
لتراه لتراها لتربطها لترجمات لترجمة لترد لترسل لترسله لترى لتزيل لتستبعده لتستخدم لتستخدمه لتستخدمها لتستمر لتستمع لتسجيل لتسجيلات لتسجيلها لتسجّل لتسجّله لتسمح
لتسمع لتسمعه لتسمعها لتسمّيه لتسند لتشاركها لتشغيله لتشمل لتصفّي لتصلحه لتصلك لتصنع لتضع لتضعها لتضعهم لتضمّ لتضيف لتضييق لتضييقها لتضييقهما لتطبع لتطبيق لتطلب
لتطلبه لتظهر لتعديل لتعدّله لتعرف لتعطي لتعطيه لتعمل لتعمله لتعيده لتعيدها لتعيدهما لتغطي لتغيير لتغييره لتغييرها لتغيّر لتغيّره لتغيّرها لتغيّرهما لتفتح لتفتحها
لتفعل لتفعيله لتقبله لتقدّم لتقدّمه لتقدّمها لتقرأ لتقرأه لتقرأها لتقسيم لتقسيمه لتقوله لتقولها لتكتب لتكتبه لتكمل لتكون لتلحق لتلصقه لتلغي لتلك لتمتد لتمرّوا
لتملأه لتمنع لتناسب لتنتقل لتنزيل لتنزيله لتنشرها لتنضم لتنظر لتنقل لتنقلها لتنهي لتواصل لتوصي لتوفير لتُعدّ لتُكمل لتُنهيها لجزء لجلب لجلبها لجميع لحذف لحساب
لحظات لحظة لحفظ لحفظه لحفظها لخطوته لدعوة لدى لدي لديك لديه لديها لديهم لذا لذلك لرؤية لرمز لزم لزملائك لزميل لست لسفر لسفرين لشخص لشرح لشيء لصاحبه لصفحة لصق
لصنع لضمّ لطريقة لطلب لطلبه لعدة لعرض لعرضه لعرضها لعكس لعمل لعناوين لغات لغاتك لغاتنا لغاتها لغة لغةً لغتان لغتك لغته لغتها لغتين لغيرك لـ لفتح لفتحه لفتحها
لفحص لفرق لفرقك لفريق لفريقك لفريقهم لفعل لقاء لقائد لقاموس لقد لقراءة لقراءتها لقراءتهما لقطة لقفلها لقول لقولها لقياس لك لكتابة لكتابته لكل لكن لكنه لكنها لكي
للآخرين للآيات للآية للأجزاء للأسئلة للأسفل للأشخاص للأصحاح للأصحاحات للأصحاحين للأعلى للأمام للأمثال للإجابة للإضافة للإيقاف للاتصال للاحتفاظ للاختيار للاستخدام
للاستماع للانتقال للانضمام للبحث للبدء للبرامج للبيع للتأكد للترجمة للترخيص للتسجيل للتسجيلات للتشغيل للتطبيق للتعديل للتنزيل للتو للتواصل للجانب للجزء للجزأين
للجميع للحصول للحظة للحفظ للخروج للخطر للخطوة للدخول للربط للرجوع للرد للرفع للرمز للزملاء للسفر للسماح للشاشة للشخص للشركاء للطلب للعامة للعثور للعرض للعلم
للعمل للعهد للعودة للغات للغة للغتهم للغتين للفتح للفحص للفرق للفريق للفواتير للقراءة للقصص للكتاب للكتابة للكل للكلمات للكلمة للمتابعة للمترجمين للمجموعة
للمحاولة للمحتوى للمراجعة للمراجعين للمسؤول للمساعد للمساعدة للمستشار للمسح للمشاركة للمعاينة للمقارنة للمقاطع للمقطع للملاحظة للمنسق للمنظمات للمنظمة للمواد
للموقع للنسخة للنشر للنظر للنمو للنوع للهواتف للوراء للوصول لم لماذا لمجموعة لمجموعتك لمحتوى لمدة لمسؤول لمسؤولي لمستها لمسح لمسحه لمشاركة لمشاركته لمقارنة
لمقاطع لمقطع لمقطعي لمقطعين لملاحظات لملاحظة لمن لمنظمات لمنظمتك لن لنا لنسخة لنسخه لنشره لنشرها لنغيّره لنفسك لنقله لنوع له لها لهاتف لهذا لهذه لهم لهما لهواتف
لو لوجه لوحة لورشة لوضعها لون لونه لونها لونًا لي ليأخذ ليتأكد ليتمكن ليجري ليجيب ليجيبوا ليحصل ليراه ليراها ليرى ليس ليسا ليست ليستمر ليشارك ليصبح ليظهر ليعرض
ليعرف ليعمل ليفهم ليكمل ليكون ليمسحه ليمسحوه ليمكن ليناسب ليناسبا لينضم ليوم ليُسمح مؤخرًا مؤذٍ مؤرشف مؤسستك مؤسستها مؤقت مؤقتًا ما مادة ماذا مباشر مباشرة مبدئية
مبكرًا متأخر متأخرة متأكدًا متابعة متابعته متابعًا متاح متاحة مترجم مترجمان مترجمو مترجموك مترجمي مترجميك مترجمين مترجميها مترجمًا متشابهة متصفح متصفحك متصفحه
متصل متصلة متصلًا متطابقة متطابقتين متطابقين متقاربة متقدم متقدمة متقدّم متقطع متوفر متوقف متوقفة مثال مثل مثلها مثلًا مجانية مجتمعهم مجددًا مجلد مجلدات مجلداته
مجلدان مجلدًا مجموعات مجموعة مجموعتا مجموعتك مجموعته محادثة محاولات محاولة محتواك محتوانا محتواه محتواها محتوى محدد محددة محدّثة محدّثين محدّدة محذوفة محرر محطات
محطة محطتان محظور محفوظ محفوظة محفوظًا محل محله محليون محلّ محمية مختار مختارة مختارون مختارًا مختلف مختلفة مختلفين مختلفًا مخصص مخطط مخططًا مخفي مخفية مخفيًا
مدة مدخل مدمج مدى مديرها مر مراجع مراجعات مراجعة مراجعتان مراجعتك مراجعته مراجعتها مراجعتهم مراجعًا مراجِع مربع مربعاتها مربعًا مربوط مربوطان مربوطة مربوطتان
مربوطًا مرة مرتبط مرتبطة مرتبطين مرتبطًا مرتين مرتّب مرتّبة مرتّبًا مرجعه مرجعية مرحبًا مرحلته مرفق مرفوض مرقّم مرقّمة مرور مرورك مرورها مرّ مرّر مرّوا مزامنة
مزامنته مزامنتها مزمور مزيد مسؤول مسؤولها مسؤولو مساحة مساحته مسار مسارات مساراتك مسارك مسارًا مساعدة مساعدتك مسافات مسبقًا مستبعد مستبعدان مستبعدة مستبعدًا
مستخدم مستخدمة مستخدمًا مستشار مستعد مستعدًا مستقرًا مستقل مستقلًا مستقيم مستمر مستمرًا مستمع مستمعان مستمعون مستمعين مستمعًا مستند مستندات مستندان مستنده
مستندًا مستوى مستوياته مسجل مسجلة مسجّل مسجّلة مسح مسحت مسحهما مسحوب مسموح مسوداتك مسودة مسودتك مسيء مشاركة مشاركته مشاركتها مشاهدوها مشتركة مشروعك مشطوبة مشغول
مشغولة مشغَّل مشغّل مشغّلًا مشكلات مشكلة مصادقة مصدر مصدره مصدرها مصدرهما مصطلح مصطلحات مصطلحان مصطلحه مصطلحًا مصنوع مصنوعة مضاءة مضايقيّ مضمّن مضمّنة مضمّنين
مضى مطابق مطابقة مطفأ مطلوب مطلوبان مطلوباً مطلوبة مطلوبًا مطولاً مطولًا مظهرًا مع معاينة معدّل معرفة معرفته معروض معروضة معروف معروفة معظم معك معلومات معلوماته
معناه معناها معناهما معنى معه معها معهم معيّنة معًا مغادرة مغلق مغيّرة مفاتيح مفاهيم مفتاح مفتاحك مفتاحًا مفتوح مفتوحة مفتوحًا مفردات مفرّغ مفعّل مفعّلة مفقود
مفكرة مفهوم مفهومان مفهومًا مقابل مقارنة مقارنةً مقاطع مقاطعك مقاطعه مقاطعها مقالات مقالاته مقالة مقالتان مقبضه مقتبس مقترح مقدس مقدمة مقدَّمة مقسّمة مقسّمًا
مقطع مقطعا مقطعان مقطعك مقطعه مقطعها مقطعين مقطعًا مقفل مقفلة مكالمة مكان مكانان مكانك مكانه مكانها مكانًا مكتبة مكتبتك مكتمل مكتملة مكتوب مكتوبة ملاحظات
ملاحظاتك ملاحظاته ملاحظة ملاحظتان ملاحظتك ملاحظتهم ملخصًا ملف ملفات ملفاتك ملفاته ملفان ملفك ملفين ملفًا ملكية ملكًا ملي مما ممتلئ ممتلئة مملوء ممن من مناسبًا
منتظر منتهي منح منحه منخفضة منذ منزّلًا منسق منسوخ منشور منشورة منضم منضمًا منطقة منطوقة منظمات منظماتك منظمة منظمتك منظمتنا منظمته منظمتها منفصلة منفصلًا منك
منه منها منهم منهما مني مهاجمة مهام مهم مهما مهمة مهمتان مواد موادك موادها موادّ موارد مواضع موافقة موافقتك موثّقة موجود موجودة موجودتان موجودًا مورد موردين
موردًا موصولة موصولًا موصى موضع موضعك موضوعة موعد موقع موقعك موقعًا موقوف ميغابايت ميكروفون ميولهم مَن مُتحقَّق مُحدَّث مُحدَّثة مُحدَّثين مُحدَّثًا مُختار مُدرج
مُدرجة مُستخدم مُستخدمًا مُستخدَمة مُسجَّل مُسجَّلان مُسجَّلة مُسجَّلًا مُسح مُشارَك مُشارَكة مُشارَكًا مُشاهِد مُشغَّل مُصحَّحة مُعدًّا مُعدّ مُقترح مُقترحة
مُقدَّم مُقسَّم مُنشأة مُنظَّف مُنظَّفة مُنظَّفين مُنظَّفًا مُوقَّت مُوقَّتان مُوقَّتة مُوقَّتًا نافذة ناقصة نبحث نبذة نتائج نتصرف نتمكن نتيجة نتيجتين نجح نجد
نجلب نجيب نحن نحو نخبرك نرسل نرى نزّل نزّلته نزّله نسبة نستطع نسخ نسخة نسخةً نسختان نسختك نسخته نسختها نسختهم نسختين نسخه نسخهم نسخًا نسيت نشاط نشاطًا نشر نشرت
نشرته نشره نشرها نشط نشطة نص نصف نصك نصنع نصه نصها نصي نصية نصًا نطاق نطقها نظرة نظرتك نظّف نعرف نعطيك نعم نفدت نفس نفسك نفسه نفسها نفسيهما نقاط نقطة نقطتان نقل
نقله نقّح نقّحه نكتب نمطك نمطًا نموذجًا ننظر نهائيًا نهاية نهايته نوع نوعه نوعها نوعًا نيابةً نيبالية نُزّل نُشر نُشرت نُظّف نُظّفت نُقل نُقّح هاتان هاتف هاتفك
هاتفه هاتفين هاتين هدف هدفها هدفًا هذا هذه هكذا هل هم هما هنا هناك هو هواتف هواتفك هواتفهم هواتفي هوذا هويتهم هي و وآخرون وآيات وآياته وآية وآيتان وأبقِ وأبقِها
وأجب وأجزاءه وأخبار وأدلة وأدوارهم وأرسل وأرسلها وأرقام وأسئلة وأسفاره وأسفلها وأسماء وأشخاصها وأصبحت وأصحاح وأصحاحات وأصحاحاته وأضف وأضفها وأعد وأعمال وأفرادها
وأكثر وألقِ وأمام وأن وأنت وأنتم وأوصِ وأي وأين وأيها وأيّها وأُبقيت وإجابتك وإخبارنا وإذا وإرسالها وإعادة وإعداداتك وإعداداتها وإلا وإلى وإليه وإن وإنجازه وابحث
وابدأ واثنان واثنتين واثنين واحد واحدة واحدًا واحفظ واحفظه واختر واختره واختيار وادعُ واربطه وارفع وارفعها واستخدام واستخدامه واستلام واستمع واسحب واسم واسمح
واسمك واصل واضح واضحة واضحًا واضغط واطلب واعرض وافتح وافق وافقوا واقبل واقبله واقرأه واكتب واكتبه واكتبها واكتمل والآيات والأحدث والأخطاء والأدلة والأدوار
والأسئلة والأسماء والأشخاص والأشياء والأصحاح والأصوات والأفلام والأقسام والأوصاف والإحالات والإشعارات والإصدارات والإعدادات والاتصال والاسم والانضمام والبريد
والبقية والبنفسجية والترخيص والتسجيلات والتعليقات والتقدّم والتوقف والتي والثلاثون والثلاثين والجزء والجهة والحد والحصول والحظر والحواشي والخامسة والخرائط
والخصوصية والخط والخطة والخلف والخيارات والداعمين والدور والرابط والرسائل والرقم والروابط والزر والسجل والشارة والصق والصوت والطلب والطول والعثور والعلامة والعمل
والعنوان والعودة والفاحصين والفرق والفريق والقادة والقالب والقصص والقوالب والقواميس والقيم والكلمات والكنيسة واللغات واللغة والمتابعون والمترجم والمجتمع
والمجلدات والمحتوى والمراجعات والمراجعون والمزيد والمساحة والمسار والمسارات والمشاهدون والمقاطع والمقدمات والمكتمل والمكتملة والملاحظات والملوّنة والمناقشات
والمنظمة والمهام والمواد والموافقة والموضع والنسخ والنشر والنص والنقطة والوقت واليوم وانتظر وانتقل وانسخه وبأي وبالأسباب وبريدي وبطاريته وبطريقة وبلدها وبما
وبمعدّل وبيانات وتأخذ وتأخذه وتابع وتاريخيه وتبقى وتتنحّى وتتوقف وتحتاج وتحتفظ وتحتها وتحدث وتحديد وتحفظ وتختار وتدعه وتدوين وترتيبها وترجمات وترخيصه وترسلها
وترى وتستمع وتسجيل وتسجيلات وتسجيلاتها وتسجيلك وتسمح وتسمعه وتسمعها وتسميتها وتشاركه وتشغيل وتصل وتضمّك وتطبيق وتطلب وتظهر وتغادر وتغطي وتغيير وتغييراتك وتغييران
وتغييرها وتغيّره وتفحصه وتقترح وتقدمه وتقدّمها وتقرأ وتقسيم وتكتبه وتكلم وتكون وتمت وتناقشوا وتنتقل وتنشره وتنشرها وتنظيمه وتنقيحها وتوقف وتوقيتات وتُؤرشف
وتُجهَّز وتُرفع وتُرك وتُستثنى وتُستثنيان وتُسمّى وثبّته وثلاثون وجداول وجدت وجدنا وجهًا وجود وجوده وجيدة وجّه وجّهها وحالته وحاول وحتى وحدك وحده وحدها وحدّد
وحذف وحذفها وحسابك وحسب وحظره وحيث وحين وخذه وخرائط وخريطة ودليل ودليلهم ودورك وذكر وراءها وردت ورقم ورمز ورمزها ورمزهم ورموزها وروابطها ورُفض ورُوجع وزر وزرّها
وسؤالك وسائط وسائل وساعة وسببك وستجد وستحتفظ وستصبح وسجل وسجلات وسجله وسجّل وسفر وسفران وسياسة وسيحصلون وسيستمر وسيصل وسيكون وسيلة وسيلتا وسيلزم وسيُحفظ وشارك
وشاشته وشاهد وشرطات وشغّل وصفحة وصل وصلت وصلتك وصنع وصوت وصوته وصوتها وصور وصول وصولًا وصّل وصّلها وضعت وضغطة وطبيعي وطريقة وطريقته وطلب وطلباتهم وطلبت وطول وعدد
وعدم وعدّله وعرضه وعلى وعليه وعليها وعمل وعملها وعملي وعندما وعنوان وعيّنات وغير وغيرهم وغيّر وفحص وفحصها وفحوصاتها وفريق وفريقك وفعّل وفق وفقها وفي وفيديوهات
وفيلم وفيه وفيها وفّر وقائمة وقت وقتها وقتًا وقد وقرر وقرّر وقل وقله وقوائم وكتابة وكتابك وكذلك وكل وكلمات وكلماتك وكلمة وكلها وكم وكيف وكيل وكيلي ولا ولتنظيف
ولغة ولغتان ولغته ولكلٍّ وللعودة وللقادر ولم ولماذا ولمن ولن وله ولهاتف وليس وليست وما وماذا ومتى ومثالًا ومدى ومراجعاتك ومراجعاته ومراجعاتها ومراجعته ومرة
ومسارات ومستشار ومستوياته ومشاركة ومشاركته ومشرفو ومع ومعرّفه ومعناها ومعه ومعها ومفتاح ومفتاحه ومقاطع ومقاطعك ومقبولًا ومقدار ومقطع ومقطعان ومقطعه ومكانها
وملاحظات وملاحظاته وملاحظاتها وملاحظة وملفاتها ومن ومنه ومواد ومواده وموادها وموادّه وموصى ومَن ونادرًا ونبلّغ ونحذف ونخبرك ونسخه ونشر ونص ونصوص ونعرض ونقل
ونقلها ونمطًا ونهايته وهدفها وهذا وهل وهم وهنا وهو وهي وواحد وواحدة وواحدًا وواصل ووجّهه ووجّهها ووسائل ووسيلة ووضع ويأخذ ويبقى ويبيعه ويتابع ويتحقق ويتوقف ويتيح
ويجب ويجده ويجعلها ويجلب ويجيب ويحتفظ ويحصل ويحفظ ويحفظه ويحفظها ويختار ويخصك ويدخل ويذهب ويراها ويربطها ويرسل ويرسله ويرسلها ويرى ويزيل ويسأل ويستمر ويسجله
ويسجّل ويسمح ويسمعه ويسمعونه ويشاركه ويشغّله ويشمل ويصلها ويضعه ويضغط ويضمّك ويضيف ويضيفها ويطلب ويظهر ويعدّله ويعدّلوها ويعرض ويعرضه ويعود ويغلق ويغيره ويغيّر
ويفتح ويفتحه ويفتحها ويفحصونها ويقرؤونها ويقول ويقولون ويكتب ويلزم ويمر ويمكن ويمكنك ويمكنه وينتظر وينتقل وينزّل وينزّله وينسى وينقله وينهي وينهيه ويوجّهه ويوصي
ويوضح ويُبقونه ويُحفظ ويُربط ويُرسل ويُرسَل ويُرفع ويُضاف ويُظهر ويُفتح ويُقترح ويُنزَّل ويُنزّل ويُوقف وُجدت وُضع وُضعت يأتي يأتِ يأخذ يأخذك يؤخّر يؤكده يؤمنون
يا يبحث يبدأ يبدو يبقى يبقي يبقيان يبقيك يبني يبنيها يبين يبيّن يتأثر يتابع يتابعه يتابعون يتابعونه يتبع يتبعه يتبعها يتتبع يتجدد يتحدث يتحدثها يتحدّث يتحقق
يتحول يتخطى يتخلص يتخلّص يتذكّر يتراجع يترجم يترجمون يترجمونه يترك يتركه يتركها يتسع يتشاركان يتشاركون يتصرف يتصل يتضمّنه يتعلق يتغير يتغيّر يتقدّم يتكلم يتكلمها
يتكون يتكوّن يتم يتمكن يتوفر يتوقف يتيح يثبّت يثبّتكم يجب يجتازا يجتز يجد يجدك يجده يجدونه يجدونها يجرب يجري يجعل يجعله يجعلها يجلب يجلبه يجلبها يجمع يجمعها
يجهزون يجوز يجيب يجيبوا يجيبون يحاول يحتاج يحتاجان يحتاجه يحتاجون يحتفظ يحتفظون يحتوي يحدث يحدد يحددها يحدّث يحدّد يحدّدها يحذف يحذفه يحذفها يحسب يحصل يحصلون
يحصي يحفظ يحفظه يحق يحكيه يحل يحلّ يحمل يحمله يحملها يحوي يحويه يحوّل يخالف يخالفها يخبرك يختار يختاره يختارون يخرج يخص يخصها يخضع يخفي يخفيه يدخل يدرس يدعو
يدويًا يدير يديرون يذكر يذهب يراجع يراجعوا يرام يراه يراها يربط يربطه يربطها يرتبط يرجع يرد يرسل يرسله يرفض يرفع يرفعه يرفعها يرقّم يرون يرونه يرى يريد يريدان
يريدون يريك يزال يزيل يزيله يزيلها يسأل يسألك يساعد يساعدك يساعدهم يساعدون يستأذنك يستبدل يستبعده يستجب يستحق يستحقان يستخدم يستخدمان يستخدمه يستخدمها يستخدمهما
يستطع يستطيع يستطيعان يستطيعه يستغرق يستلم يستمر يستمع يستمعون يستورد يسجلون يسجّل يسجّله يسجّلها يسجّلهما يسجّلوا يسجّلون يسجّلونه يسحب يسرد يسمح يسمع يسمعه
يسمعها يسمعونه يسميه يسمّي يسمّيه يسمّيها يسير يشارك يشاركه يشاركها يشبه يشجّع يشرح يشرحه يشغّل يشغّله يشمل يشملها يصبح يصعب يصل يصلا يصله يصلهم يصنع يصنعه
يصنعونها يصير يضع يضعه يضعها يضغط يضم يضمّ يضمّك يضمّه يضيع يضيعان يضيف يضيفه يضيفها يضيفون يضيفونه يطابق يطابقا يطرح يطلب يطلبه يطلبوا يطلبون يطويها يظهر يعتمد
يعد يعدّ يعدّل يعدّلها يعدّها يعرض يعرضه يعرف يعرفك يعرفه يعرفها يعرّض يعطي يعطيه يعطيها يعطيهم يعطّله يعلّم يعمل يعملان يعمله يعملون يعني يعود يعيد يعيدك يعيده
يعيدها يعيدهم يعيدوا يعيق يغادر يغطي يغطيه يغلق يغيّر يغيّرها يغيّرون يفتح يفتحه يفتحها يفتحونها يفحص يفحصه يفحصون يفعل يفعله يفعلونه يفعّل يفقد يفهم يفهمها
يفهمون يفهمونها يقارن يقبل يقبله يقبلها يقبلوك يقبلون يقبلونك يقترب يقترح يقدم يقدّم يقدّمه يقدّمها يقرأ يقرأه يقرأها يقرؤه يقرؤها يقرؤون يقرر يقسّم يقسّمه
يقسّمها يقسّمهما يقول يقوله يقولها يقولوا يقولون يقولونها يقوم يقومون يكتب يكتبه يكتبها يكتمل يكفي يكلمك يكمل يكن يكون يلتقي يلزم يلزمك يلغي يليه يمتلئ يمر يمرّ
يمسح يمسحه يمسحوا يمسحون يمكن يمكنك يمكننا يمكنه يمكنها يمكنهم يملأ يملك يملكه يملكها يمنعك يناسب يناسبك ينبغي ينتبه ينتظر ينتظران ينتظرك ينتظره ينتقل ينتمي ينته
ينتهون ينتهي ينتهِ ينجح ينزع ينزّل ينزّلها ينساك ينسخ ينسخه ينسخها ينسى ينشئ ينشر ينشره ينشرها ينشرون ينشرونها ينضم ينضمون ينطبق ينظر ينعكس ينقسم ينقص ينقطع ينقل
ينقلك ينقله ينقلها ينهي يواصل يوجد يوزّعون يوصلوا يوصي يوضح يوضع يوقف يوقفه يوقّت يوم يومان يومين يومًا يومَي يُؤخذ يُبقي يُبقيه يُترجم يُترك يُتكلم يُثبَّت يُجب
يُجتاز يُجرى يُحتسب يُحتفظ يُحدَّد يُحذف يُحذفا يُحسب يُحفظ يُحمَّل يُخبَر يُخبَرون يُختار يُختر يُخرج يُخرجه يُخفي يُدخل يُدخلك يُذكر يُراجَع يُربط يُرجى يُرسل
يُرسَل يُرسَلان يُرفع يُرفعا يُرقَّم يُزال يُزيل يُزَل يُسأل يُستخدم يُسجَّل يُسمح يُسمع يُشارَك يُشغَّل يُشغّل يُشغّله يُصنع يُضاف يُضَف يُطبَّق يُطلب يُظهر
يُعاد يُعثر يُعدّ يُعدّون يُعرض يُعطى يُعطَ يُغلق يُفتح يُفحص يُفقد يُفهم يُقارَن يُقال يُقبل يُقدَّم يُقرأ يُقسم يُقسَّم يُكتب يُكمل يُكملها يُلغيه يُلوَّن
يُمسح يُملأ يُنجز يُنزَّل يُنسخ يُنشأ يُنشئ يُنشئها يُنشر يُنشرا يُنقل يُنهي يُوصى
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['hi'] from regexp_split_to_table(btrim($w$
अंक अंकों अंग्रेज़ी अंत अंतर अंतिम अंदर अंदाज़ा अंश अंशों अकाउंट अकेली अकेले अक्षर अक्षरों अक्सर अगर अगला अगली अगले अगुवाई अच्छा अच्छी अच्छे अज्ञात अटक अटका अटकी
अठारह अधिक अधिकतम अधिकार अधिकारियों अधूरा अध्ययन अध्याय अध्यायों अनदेखा अनब्लॉक अनिवार्य अनुग्रह अनुच्छेद अनुच्छेदों अनुमति अनुमतियाँ अनुरोध अनुरोधों अनुवाद
अनुवादक अनुवादकों अनुवादों अनुसार अनौपचारिक अन्य अप अपडेट अपना अपनी अपने अपने-आप अपमानजनक अपलोड अब अभी अभी-अभी अम्हारिक अरबी अर्थ अलग अलग-अलग अवधि असर असली
अस्वीकार आ आ-जा आँकड़े आँकड़ों आँख आइकन आइटम आई आईं आउट आए आएँ आएँगी आएँगे आएगा आकर आकार आख़िर आख़िरी आखिर आखिरी आग आगे आगे-पीछे आज आज़मा आज़माएँ आज़माता आज़माया
आठ आतंकवाद आता आती आते आत्मा आधा आधी आना आनी आने आप आपका आपकी आपके आपको आपने आपस आपसे आम आमंत्रित आमतौर आमने-सामने आयत आयतें आयतों आया आयात आवाज़ आस-पास आसपास
आसान आसानी इंटरनेट इंडोनेशियाई इंतज़ार इंस्टॉल इकट्ठा इकतीस इजाज़त इतना इतनी इतने इतिहास इन इनका इनकी इनके इनबॉक्स इनमें इनवाइट इनसे इन्हें इम्पोर्ट इम्पोर्टर
इरादा इस इसका इसकी इसके इसने इसमें इसलिए इससे इसी इसे इस्तेमाल ईमेल उँगली उठाए उठाया उण्डेलूँगा उतना उतनी उतने उत्तर उदाहरण उद्देश्य उन उनका उनकी उनके उनमें उनसे
उन्हीं उन्हें उन्होंने उपकरण उपयोग उपलब्ध उपलब्धि उपलब्धियाँ उम्मीद उम्र उलटने उस उसका उसकी उसके उसने उसमें उससे उसी उसे ऊपर एक एक-एक एक-दूसरे एक-दो एक्सेस एजेंट
एडमिन ऐप ऐसा ऐसी ऐसे ऑडियो ऑथेंटिकेटर ऑनलाइन ऑपरेशंस ऑफ़लाइन ओर और कंप्यूटर कंसल्टेंट कई कटा कतार कदम कदमों कनेक्ट कनेक्टेड कनेक्शन कब कभी कम कमी कर करके करता
करती करते करते-करते करना करनी करने करीब करूँ करे करें करेंगी करेंगे करेगा करेगी कल कलीसिया कह कहता कहती कहते कहना कहने कहा कहाँ कहानियाँ कहानियों कहानी कहिए कही
कहीं कहे कहें क़रीब का काट काटें काम कामों कारण कार्ड कार्यदिवसों कार्रवाई कि किए कितना कितनी कितने किताब किताबें किताबों किन किनारे किन्हीं किया किस किसका किसकी
किसके किसने किसलिए किससे किसी किसे की कीजिए कुंजी कुआँ कुछ कुल कूड़ादान कृपया के केबल केवल कैप्शन कैमरा कैमरे कैलकुलेटर कैसा कैसी कैसे कॉपी कॉपीराइट कॉलम को
को-ऑर्डिनेटर कोई कोड कोने कोशिश कोशिशें कौन कौन-सा कौन-सी कौन-से क्या क्या-क्या क्यों क्योंकि क्रम क्रमों क्रॉस क्लिक क्लिप क्वेस्ट खतरे खत्म खबरें ख़त्म ख़राब
ख़ुद खाई खाईं खाएँगी खाएँगे खाता खाते खाने खाली खास खिसकाइए खिसकाएँ खिसकाना खिसकाने खिसकाया खींचिए खींचें खुद खुल खुलकर खुलता खुलती खुलते खुलने खुला खुली खुले खो
खोखला खोखली खोज खोजता खोजते खोजने खोजें खोती खोने खोया खोल खोलकर खोलता खोलती खोलते खोलना खोलने खोला खोलिए खोली खोले खोलें खोलेगा गई गईं गए गड़बड़ गड़बड़ी गति
गतिविधि गया गलत गलती गहरा गहरी ग़लत गाँव गाइड गाइडों गाढ़ा गाढ़ी गायब गिन गिनकर गिनता गिनती गिना गिनी गिने गीत गीतों गुज़रता गुज़रती गुज़रते गुप्त गैरकानूनी गोला
गोले ग्रे ग्लोब घंटा घंटी घंटे घंटों घटते घड़ियों घड़ी घुसने घूमता घेरा घेरे चरण चरणों चरवाहा चर्चाएँ चर्चाओं चल चलता चलती चलने चला चलाए चलाएँ चलाता चलाना चलाने
चलाया चली चले चलें चलेगा चलेगी चाबी चार चारों चार्ज चार्जर चार्ट चालू चाहता चाहते चाहने चाहिए चाहे चाहें चित्र चित्रों चिपका चिपकाएँ चिपकाने चिह्न चिह्नित चीज़
चीज़ें चीज़ों चीनी चुका चुकी चुके चुन चुनकर चुनता चुनती चुनते चुनना चुनने चुना चुनाव चुनावों चुनिए चुनी चुने चुनें चुनेंगे चुप चुप्पी चेक चेकपॉइंट चेतावनी चैट
चैनल चोरी चौंतीस चौड़ाई चौड़ी छह छाँटना छाँटने छाँटें छायांकित छिन छिप छिपा छिपाएँ छिपाता छिपाते छिपाने छिपाया छीन छूकर छूटा छोटा छोटी छोटे छोड़ छोड़कर छोड़ता
छोड़ते छोड़ने छोड़ा छोड़िए छोड़े छोड़ें जगह जगहें जगहों जब जमा जल्द जल्दी जवाब जवाबों जहाँ ज़रिए ज़रूरत ज़रूरी ज़िप ज़िम्मेदारी ज़िला ज़्यादा ज़्यादातर जा जाँच
जाँचकर जाँचकर्ता जाँचता जाँचती जाँचते जाँचना जाँचने जाँचा जाँचे जाँचें जाँचेगा जाँचों जाए जाएँ जाएँगी जाएँगे जाएगा जाएगी जाकर जाता जाति-नस्ल जाती जातीं जाते
जानकारी जानता जानती जानते जानना जानने जानबूझकर जाना जानी जाने जानें जाया जारी जितना जितनी जितने जिन जिनका जिनकी जिनके जिनमें जिनसे जिन्हें जिस जिस-जिस जिसका
जिसकी जिसके जिसने जिसमें जिससे जिसे जुड़ जुड़कर जुड़ता जुड़ती जुड़ते जुड़ना जुड़ने जुड़ा जुड़िए जुड़ी जुड़े जुड़ें जुड़ेंगी जुड़ेंगे जुड़ेगी जैसा जैसी जैसे
जैसे-जैसे जो जोड़ जोड़ता जोड़ती जोड़ते जोड़ना जोड़ने जोड़ा जोड़िए जोड़ी जोड़े जोड़ें जोड़ेंगे झंडा झंडे झलक टाइप टिक टिप्पणी टीका टीम टीमें टीमों टुकड़ा टुकड़े
टूट टूटी टूलबार टेक्स्ट टेबल टेम्पलेट टेस्टिंग टैप टैब टोकन ट्रांसलेशन ट्रे ट्रैकिंग ठीक डाउनलोड डाल डालता डालते डालने डालें डिब्बे डिवाइडर डिवाइस डिवाइसों डेटा
डेमो डैश डैशबोर्ड डोमेन ड्राइव ड्राफ़्ट ढाँचा ढाँचे ढालकर ढूँढ ढूँढकर ढूँढता ढूँढते ढूँढना ढूँढने ढूँढ़ने ढूँढा ढूँढिए ढूँढे ढूँढें तक तब तभी तय तरफ तरफ़ तरह
तरीका तरीके तरीकों तस्वीर तस्वीरें तस्वीरों तहत ताकि तागालोग ताज़ा तारीख तारीख़ तारीखें ताला तालिका ताले तीन तीर तीसरा तुम तुरंत तुलना तेज़ तैंतीस तैयार तैयारी
तो तोड़ता तोड़ती तोड़ने तौर था थाई थी थीं थे थोड़ा थोड़ी थोड़े दबाइए दबाए दबाएँ दबाकर दबाना दबाने दर दर्ज दर्शक दल दस दस्तावेज़ दाईं दाएँ दादा-दादी दायरा दिए दिख
दिखता दिखती दिखते दिखने दिखा दिखाए दिखाएँ दिखाएगा दिखाता दिखाती दिखाते दिखाना दिखाने दिखाया दिखे दिखें दिखेंगी दिखेंगे दिखेगा दिखेगी दिन दिन-दर-दिन दिन-ब-दिन
दिनों दिया दिलाएँ दिलाने दिशानिर्देश दी दीं दीजिए दुनिया दूर दूसरा दूसरी दूसरे दूसरों दे दें देंगे देकर देख देखता देखती देखते देखना देखनी देखने देखा देखीं देखे
देखें देखेंगी देखेंगे देखेगा देखेगी देगा देगी देता देती देतीं देते देना देने देर देश देशों दो दोनों दोबारा दोस्त दौर दौरान द्वारा धधकते धन्यवाद धमकी धीरे ध्यान
ध्वनि न नंबर नंबरों नई नए नक्शा नक्शे नग्नता नज़र नतीजा नतीजे नदी नफ़रत नमस्ते नमूने नया नहीं ना नाम नामों नारंगी नि निकल निकलता निकलने निकलें निकाल निकालता
निकालने निकालें निजता निजी निमंत्रण नियम नियमों निर्देश निर्भर निर्यात निलंबित निशान निष्क्रिय नीचे नीति नीतिवचन नीला नीली नीले नुकसान ने नेटवर्क नेपाली नोट
नोटपैड नोटिफ़िकेशन नोट्स न्योता न्योते न्यौता पंक्ति पंक्तियाँ पंक्तियों पंद्रह पकड़कर पकड़ें पक्का पक्के पट्टियाँ पट्टी पड़ पड़ता पड़ती पड़ाव पड़ेगी पढ़ पढ़कर
पढ़ता पढ़ती पढ़ते पढ़ना पढ़ने पढ़ा पढ़िए पढ़ी पढ़े पढ़ें पता पते पत्रियाँ पद पद-क्रम पद-दर-पद पदों पन्ने पन्नों पर परख परखने परत परतों परिचय परियोजना परियोजनाएँ
परिवार परीक्षण पर्याप्त पल पलट पलों पवित्रशास्त्र पसंद पहचान पहचानना पहला पहली पहले पहुँच पहुँचता पहुँचती पहुँचते पहुँचने पहुँचा पहुँचाए पहुँचाता पहुँचाना
पहुँचाने पहुँचाया पहुँची पहुँचीं पहुँचे पहुँचेगा पा पाँच पाए पाएँगे पाठ पाठक पाठों पाती पाते पाना पाने पाप पाया पार पालन पास पास-पास पासवर्ड पिछला पिछली पिछले
पीछे पीला पीले-नारंगी पु पुराना पुरानी पुराने पुर्तगाली पुष्टि पुस्तक पुस्तकें पुस्तकों पूछ पूछता पूछने पूछा पूछे पूछें पूछेगा पूरा पूरी पूरे पृष्ठभूमि पेंटिंग
पेज पेजों पेन पेस्ट पैंतीस पैटर्न पैमाने पैराग्राफ़ पॉज़ प्रकार प्रकारों प्रकाशक प्रकाशन प्रकाशित प्रक्रिया प्रगति प्रति प्रतियाँ प्रतीक्षा प्रबंधन प्रबंधित
प्रयास प्रविष्टि प्रविष्टियाँ प्रश्न प्रस्ताव प्रिंट प्रीव्यू प्रेरितों प्रोग्राम प्रोग्रामर प्रोग्रामों प्लस प्लेयर फ़र्क फ़ाइल फ़ाइलें फ़ाइलों फ़िल्टर फ़ीडबैक
फ़ील्ड फ़ुटनोट फ़ैसला फ़ैसले फ़ॉर्म फ़ॉलो फ़ोटो फ़ोन फ़ोनों फ़ोल्डर फ़ोल्डरों फिर फील्ड फेंक फैसला फॉलो फोन बँटती बँटवारा बँटा बंद बगल बचाने बची बचे बच्चे बजाय
बटन बटनों बड़ी बड़े बढ़ बढ़कर बढ़ता बढ़ते बढ़ना बढ़ने बढ़ा बढ़ाते बढ़ाना बढ़ाने बढ़ावा बढ़िए बढ़ी बढ़े बढ़ें बता बताइए बताई बताएँ बताकर बताता बताती बतातीं बताते
बताना बताने बताया बत्तीस बदल बदलकर बदलता बदलती बदलते बदलना बदलनी बदलने बदला बदलाव बदलावों बदलिए बदली बदले बदलें बदलेंगे बदलेगा बदलेगी बन बनकर बनता बनती बनते
बनवाना बना बना-बनाया बनाई बनाए बनाएँ बनाएँगे बनाओ बनाकर बनाता बनाते बनाना बनाने बनाया बनी बनीं बने बने-बनाए बनें बनेगा बनेगी बर्ताव बर्मी बस बही-खाता बहुत बहुवचन
बाँट बाँटता बाँटती बाँटते बाँटना बाँटने बाँटा बाँटी बाँटे बाँटें बांग्ला बाइबल बाइबलें बाइबलों बाएँ बाकी बात बातचीत बातें बातों बाद बादल बार बारी बारी-बारी बारे
बाहर बाहरी बिंदी बिंदु बिंदुओं बिन बिना बिल बिल्कुल बिल्ड बीच बुज़ुर्गों बुलबुला बुलबुले बुला बुलाएँ बुलाते बुलाना बुलाने बुलाया बेच बेचने बेचें बेटा बेहतर
बैंगनी बैक बैकअप बैटरी बैठक बैठती बैठे बैठें बॉक्स बोल बोलकर बोलती बोलते बोलना बोलने बोला बोलिए बोली बोले बोलें बोलेंगे बोल्ड ब्योरा ब्योरे ब्राउज़र ब्रीफ़ ब्लॉक
भजन भजनों भट्ठे भर भरता भरती भरनी भरने भरा भरिए भरी भरोसा भले भविष्य भाग भाग-दर-भाग भागीदारों भागों भाषा भाषाएँ भाषाओं भी भूमिका भूमिकाएँ भूल भेज भेजता भेजते
भेजने भेजा भेजी भेजे भेजें मंज़ूर मंज़ूरी मतलब मदद मददगार मन मना मर्ज़ी मशीन महीना महीने महीने-दर-महीने महीनों माँग माँगता माँगते माँगना माँगने माँगा माँगी माँगे
माँगें माँगेगा माइक्रोफ़ोन मान मानक मानचित्र मानते माना मानी मापने मार्कर मार्गदर्शिकाएँ मालिक मिट मिटता मिटती मिटा मिटाए मिटाएँ मिटाता मिटाने मिटाया मिटेंगे
मिनट मिनटों मिल मिलकर मिलता मिलती मिलती-जुलती मिलतीं मिलते मिलना मिलने मिला मिलाई मिलाएँ मिलाकर मिलाने मिलाया मिली मिले मिलेंगे मिलेगा मिलेगी मीडिया मुक्त मुख्य
मुझे मुफ़्त मुश्किल मूल में मेन्यू मेमोरी मेरा मेरी मेरे मेल मैं मैप मैसेज मोटे मोबाइल मौका मौजूद मौजूदा यह यहाँ यही यहीं यहोवा या यात्रा याद ये योजना यौन रंग
रंगने रंगीन रख रखकर रखता रखती रखते रखना रखने रखा रखिए रखी रखे रखें रखेंगे रखेगा रखेगी रद्द रफ़्तार रह रहता रहती रहते रहने रहा रही रहीं रहे रहें रहेंगे रहेगा
रहेगी राय राष्ट्रीयता रास्ता रास्ते रिकॉर्ड रिकॉर्डर रिकॉर्डिंग रिन्यू रिपोर्ट रिफ़्रेश रीलोड रीसेट रुक रुककर रुकता रुकने रुका रुकिए रुकी रुकीं रुके रुकें रुझान
रूप रूपरेखा रेंज रेखा रेखांकित रेखाएँ रेफ़रेंस रोक रोकता रोकने रोके रोकें रोडमैप लंबा लंबित लंबी लंबे लक्ष्य लग लगता लगती लगते लगने लगभग लगा लगाएँ लगाता लगाने
लगाया लगी लगे ला लाइन लाइनें लाइनों लाइब्रेरी लाइव लाइसेंस लाइसेंसों लाई लाए लाएँ लागू लाता लाते लाना लाने लायक लाया लाल लिंक लिंग लिए लिख लिखकर लिखता लिखते
लिखना लिखने लिखा लिखिए लिखी लिखे लिखें लिया ली लीं लीड लीडर ले लें लेकर लेकिन लेख लेगा लेता लेती लेते लेना लेनी लेने लैंगक्वेस्ट लॉक लोकल लोकेशन लोग लोगों लोड
लौट लौटता लौटने लौटा लौटें व वर्कशॉप वर्ज़न वर्शन वर्शनों वह वहाँ वही वहीं वाक्य वाक्यांश वाक्यों वापस वापसी वाला वाली वाले वालों विंडो विकलांगता विकल्प विचार
विचाराधीन विज्ञापन विवरण वीडियो वे वेब वेबसाइट वैकल्पिक वैसा वैसी वैसे वॉइस वोट व्यक्ति व्यवस्था व्यवस्थित व्यवहार व्यस्त व्याख्या शब्द शब्द-भेद शब्द-सूचियाँ
शब्दकोश शब्दकोशों शब्दावली शब्दों शर्त शर्तें शर्तों शामिल शायद शीट शीर्षक शीर्षकों शुरुआत शुरुआती शुरुआतें शुरू शेयर शेयर-अलाइक शोर श्रेय श्रोता श्रोताओं
सँभालने संकेत संख्या संख्याएँ संख्याओं संगठन संगठनों संग्रह संग्रहण संग्रहों संदर्भ संदेश संपर्क संबंधित संभव संभाल संभालता संभालने संभालें संभावित संसाधन
संस्कृति संस्था संस्थाएँ सकता सकती सकतीं सकते सका सकी सकीं सके सकें सकेगा सक्रिय सचित्र सतानेवाले सत्यापित सत्र सदस्य सदस्यों सफ़र सफ़ाई सब सबका सबके सबको सबसे
सभी समझ समझते समझने समझा समझाएँ समझाता समझाने समझाया समझें समन्वयक समय समय-निशान समय-निशानों समर्थकों समर्थन समस्या समस्याएँ समाता समाप्त समाप्ति समीक्षक
समीक्षकों समीक्षा समीक्षाएँ समीक्षाओं समुदाय समूह समूहों समेट सर्वर सर्वाधिकार सलाहकार सवाल सवाल-जवाब सवालों सहमत सहायक सही सहेज सहेजकर सहेजता सहेजते सहेजना
सहेजने सहेजा सहेजी सहेजे सहेजें सा साइट साइन साइन-इन साझा साथ साथ-साथ साथियों साथी सादा सादे साफ़ साफ़-साफ़ साबित सामग्री सामने सामान्य सारा सारांश सारी सारे
सार्वजनिक साल सावधान सिंक सिम सिर्फ़ सिवाय सी सीधी सीधे सीमा सु सुझा सुझाई सुझाए सुझाएँ सुझाता सुझाती सुझाना सुझाने सुझाया सुझाव सुधार सुधारा सुधारे सुधारें सुन
सुनकर सुनता सुनती सुनते सुनना सुनने सुना सुनाए सुनाएँ सुनाता सुनाना सुनाने सुनाया सुनिए सुने सुनें सुनेंगे सुनेगी सुरक्षित सुसमाचार सूचना सूचनाएँ सूचियों सूची से
सेकंड सेट सेटअप सेटिंग सेटिंग्स सेव सेवा सेवाएँ सैर सौंपना स्कैन स्कैनर स्क्रीन स्क्रीनशॉट स्क्रॉल स्टडी स्टॉप स्टोर स्टोरेज स्तर स्थानीय स्थिति स्थिर स्पेनिश
स्प्रेडशीट स्रोत स्लेटी स्वाइप स्वागत स्वाभाविक स्वाहिली स्विच स्वीकार स्वीकृति हट हटता हटा हटाई हटाए हटाएँ हटाता हटाना हटाने हटाया हटेगा हटेगी हफ़्ता
हफ़्ता-दर-हफ़्ता हफ़्ते हफ़्तों हम हमने हमला हमसे हमारा हमारी हमारे हमें हमेशा हर हरा हरी हरे हल्का हल्की हाँ हाइलाइट हाथ हाल हासिल हिंदी हिंसा हिलाएँ हिलाया
हिसाब हिस्सा हिस्सा-दर-हिस्सा हिस्से हिस्से-हिस्से हिस्सों ही हुआ हुई हुईं हुए हे हेतु है हैं हैंडल हो हों होंगी होंगे होकर होगा होगी होता होती होतीं होते होना
होनी होने होम हौसा
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['ne'] from regexp_split_to_table(btrim($w$
अंक अंकभन्दा अंग्रेजी अंश अंश-अंशमा अंशका अंशको अंशमा अंशलाई अंशसँग अंशहरू अंशहरूको अंशहरूमा अंशहरूमुनि अंशहरूलाई अंशहरूले अक्षर अक्षरका अक्षरको अक्षरमा
अक्षरसम्मको अगाडि अगाडि-पछाडि अगाडिसम्म अगुवा अगुवाइ अगुवाहरूले अघि अघिको अघिबाट अघिल्ला अघिल्लो अघिल्लोभन्दा अङ्क अङ्कको अङ्ग्रेजी अङ्ग्रेजीमा अझ अझै अटाउँदैन
अडियो अडियोको अडियोमा अडियोसहित अडियोसहितका अड्किएका अड्किएको अड्किन अड्कियो अति अथवा अथेन्टिकेटर अथेन्टिकेटरको अथेन्टिकेटरमा अथेन्टिकेटरले अद्यावधिक अद्यावधिकको
अद्यावधिकहरू अधिकार अधिकारीहरूलाई अध्ययन अध्ययनका अध्ययनको अध्ययनबाट अध्ययनमा अध्ययनसँगै अध्याय अध्यायअनुसार अध्यायका अध्यायको अध्यायमा अध्यायहरू अन अनब्लक
अनलाइन अनलाइनमा अनि अनिवार्य अनुकूल अनुकूलन अनुग्रह अनुच्छेद अनुच्छेदका अनुच्छेदमुनि अनुमति अनुमतिको अनुमतिहरू अनुमान अनुरोध अनुरोधका अनुरोधको अनुरोधमा
अनुरोधसँगै अनुरोधहरू अनुरोधहरूमा अनुवाद अनुवादक अनुवादकका अनुवादकले अनुवादकहरू अनुवादकहरूका अनुवादकहरूलाई अनुवादकहरूले अनुवादको अनुवादहरू अनुवादहरूमा अनुसार
अनौपचारिक अन्तमा अन्तर्गत अन्तिम अन्तिमपटक अन्त्य अन्त्यको अन्त्यमा अन्य अन्यत्र अन्वेषण अप अपडेट अपडेटका अपडेटले अपडेटहरू अपमानजनक अपलोड अपलोडका अपलोडको
अपलोडदेखि अपलोडमा अपलोडले अपलोडहरू अपाङ्गता अपुग अपेक्षा अफलाइन अफलाइनका अफलाइनमा अब अबदेखि अभिलेख अभिलेखबाट अभिलेखमा अम्हारिक अरबी अरू अरूका अरूको अरूद्वारा
अरूपछि अरूबाट अरूलाई अरूले अर्कै अर्को अर्कोमा अर्थ अर्थबाट अर्थबारे अर्थमा अर्थसहित अलग अलि अलिकति अवधारणा अवधि अवधिअघि अवधिको अवधिमा अवस्था अवस्थामा असर
अस्वीकार अहिले अहिलेका अहिलेको अहिलेपछिको अहिलेभन्दा अहिलेलाई अहिलेसम्म अहिलेसम्मका आँखाको आइकन आइपुगे आइपुगेको आइपुगेपछि आइपुग्दै आइपुग्यो आइफोन आउँछ आउँछन्
आउँदा आउँदै आउँदैछ आउँदैछन् आउँदैन आउट आउटको आउन आउन-जान आउनुअघि आउनुभएको आउनुभयो आउनुहुन्छ आउने आउनेछ आए आएका आएको आएपछि आकार आकारमा आक्रमण आगो आग्रह आज आजका
आजको आजै आठ आतङ्कवादलाई आत्म-हानि आत्मा आधा आधाभन्दा आफू आफूमा आफूलाई आफूले आफूसँग आफै आफैँ आफैँलाई आफैँले आफ्ना आफ्नै आफ्नो आमनेसामने आमन्त्रण आयात आयातपछि
आयातले आयो आवश्यक आवाज आवाजमा आवाजले इजाजतपत्र इतिहास इतिहासबाट इतिहासमा इतिहासले इन इनको इनबक्स इनार इन्टरनेट इन्टरनेटबाट इन्टरनेटबिना इन्टरनेटमा इन्टरनेटले
इन्टरनेटविना इन्डोनेसियाली इन्स्टल इमेल इमेलका इमेलको इमेलबाट इमेलमा इम्पोर्ट इम्पोर्टर उक्साउने उजुरी उजुरीमा उजुरीहरू उति उत्तर उत्तरसँग उत्तिकै उदाहरण
उदाहरणका उद्देश्य उद्देश्यका उनका उनको उनीहरू उनीहरूका उनीहरूको उनीहरूबाट उनीहरूलाई उनीहरूले उनीहरूसम्म उपकरणहरूमा उपलब्ध उपलब्धि उपलब्धिहरू उपायहरू उल्टाउन
उल्टो उल्लेख उसले उस्तै उहाँ उहाँका उहाँकै उहाँको उहाँलाई उहाँले उहाँसँग उहाँहरूका उहाँहरूकै उहाँहरूको उहाँहरूलाई उहाँहरूले उहाँहरूसँग उही एउटा एउटाबाट एउटामा
एउटालाई एउटै एक एक-अर्काको एक-एक एक-दुई एकअर्कासँग एकको एकछिन एकछिनपछि एकतीस एकदेखि एकपछि एकपटक एकपटकमा एकभन्दा एकलाई एकै एक्लै एजेन्ट एजेन्टका एजेन्टमा
एजेन्टलाई एडमिन एडमिनले एन्ड्रोइड एप एपका एपको एपबाट एपबाहिर एपबाहिरको एपभन्दा एपमा एपमै एपलाई एपले एपसँग एपसँगै ऐच्छिक ओभरभ्यूमा औँला क कडा कति कतिपय कतिवटा कतै
कथा कथाहरू कन्सल्टेन्ट कपि कपिलाई कपी कम कमै कम्तीमा कम्प्युटर कम्प्युटरका कम्प्युटरको कम्प्युटरबाट कम्प्युटरमा करार करारको करिब कसका कसको कसबाट कसरी कसलाई कसले
कसैका कसैको कसैबाट कसैलाई कसैले कसैसँग कस्ता कस्तो कहाँ कहाँबाट कहाँसम्म कहिले कहिलेसम्म कहिल्यै का कागजात काटिएको काट्छ काट्न काट्नुहोस् काम कामका कामकै कामको
काममा काममै कामलाई कामले कामसहित कामहरू कामहरूको कायम कारण कारणको कारणसहित कारबाही कार्ड कार्डका कार्डको कार्डबाट कार्डमा कार्डले कार्यदिनभित्र कार्यशालाका कि
किन किनभने किनारा कुञ्जी कुञ्जीको कुञ्जीले कुन कुन-कुन कुनका कुनामा कुनै कुनैमा कुरा कुराका कुराकानी कुराकानीले कुराको कुराबाट कुरामा कुरालाई कुराले कुरासँग
कुरासँगै कुरासहित कुराहरू कुराहरूको कुराहरूलाई कुराहरूसहित कुरिरहेको कुर्दै कुलको कृपया के के-के के-केले केका केको केबलबाट केबाट केबारे केमा केलाई केले केही
केही-केही केहीको कै को को-को कोठाको कोड कोडका कोडको कोडतिर कोडबाट कोडमा कोडमै कोडलाई कोडले कोडसँग कोडसहित कोरिएको कोसँग कोही कोहीलाई कोहीले क्यामेरा क्यामेराको
क्यामेरालाई क्यामेराले क्याल्कुलेटर क्याल्कुलेटरमा क्रम क्रमका क्रमको क्रमबाट क्रममा क्रमले क्रमहरू क्रमहरूमा क्रमाङ्कन क्रमाङ्कनमा क्रमाङ्कनहरू क्रमैसँग क्रस
क्लाउडमा क्लिक क्वेस्ट खण्ड खण्डअनुसार खण्डका खण्डको खण्डपछि खण्डबाट खण्डबारे खण्डबाहेक खण्डभरि खण्डमध्ये खण्डमा खण्डमै खण्डलाई खण्डले खण्डसँग खण्डसँगै खण्डसम्म
खण्डहरू खण्डहरूका खण्डहरूको खण्डहरूबारे खण्डहरूमध्ये खण्डहरूमा खण्डहरूलाई खण्डहरूले खण्डहरूसँग खतरामा खन्याउनेछु खबर खाता खाताका खाताको खाताबाट खाताबिना खातामा
खातालाई खाताले खाताहरूले खाली खास खुला खुलाउनुहोस् खुलेको खुलेन खुलेनन् खुलेपछि खुलेर खुल्छ खुल्छन् खुल्दा खुल्दै खुल्दैछ खुल्न खैरो खोक्रो खोज खोजेर खोज्छ
खोज्छौं खोज्दै खोज्न खोज्नुलाई खोज्नुहोस् खोज्ने खोलिए खोलिएका खोलिएको खोलुन्जेल खोलेका खोलेर खोल्छ खोल्छन् खोल्दा खोल्दै खोल्दैछ खोल्दैन खोल्न खोल्नका खोल्नु
खोल्नुभएको खोल्नुहोस् खोल्ने खोसियो गएन गएर गडबड गत गति गतिमा गतिले गतिविधि गनिँदैन गनिँदैनन् गनिएका गनिएको गनिएजस्तै गनिन्छ गनेर गन्छ गन्ती गन्दैछ गयो गराउँछ
गराउन गरिँदैन गरिए गरिएका गरिएकाहरू गरिएको गरिएर गरिनेछ गरिन्छ गरिन्छन् गरियो गरिरहन गरिरहनुभएको गरिरहनुहोस् गरिरहन्छ गरिरहेको गरिरहोस् गरिसकेको गरिसकेपछि
गरिसक्नुभएको गरिसक्नुभयो गरिसक्यो गरिसक्यौँ गरी गरे गरेअनुसार गरेअनुसारकै गरेका गरेको गरेकोबाट गरेकोमा गरेजस्तै गरेदेखि गरेन गरेपछि गरेमा गरेर गरौँ गर्छ गर्छन्
गर्छले गर्छु गर्छौँ गर्थे गर्दा गर्दाको गर्दै गर्दैछ गर्दैन गर्दैनन् गर्न गर्नका गर्नको गर्नु गर्नुअघि गर्नुको गर्नुपर्छ गर्नुपर्दैन गर्नुपर्ने गर्नुपर्नेछ
गर्नुभएकाले गर्नुभएको गर्नुभएपछि गर्नुभयो गर्नुहुन्छ गर्नुहोस् गर्नुहोस्ले गर्ने गर्नेछ गर्नेछन् गर्नेबित्तिकै गर्नेले गर्नेहरूबाट गर्नैपर्छ गर्नैपर्ने
गर्नैपर्नेछ गर्यो गलत गल्ती गल्तीले गाउँ गाढा गाह्रो गीत गीतहरूका गुमाउँछ गृह गृहपृष्ठ गृहपृष्ठबाट गृहपृष्ठमा गैरकानुनी गोठाला गोठालो गोपनीयता गोप्य गोलो गोलोले
ग्लोब घडी घडीमा घडीले घण्टा घण्टाका घण्टाभित्र घण्टीमा घण्टीले घुम्छ घुम्ने घृणा घेरा घेराको घेरिएको चरण चरणअघि चरणअघिका चरणका चरणको चरणबाट चरणमध्ये चरणमा चरणलाई
चरणले चरणसँग चरणहरू चरणहरूअघि चरणहरूका चरणहरूको चरणहरूबाट चरणहरूले चलाउँछ चलाउन चलाउनुहोस् चलाउने चलाएको चलिरहन्छ चलिरहेको चलिरहोस् चलून् चलोस् चल्छ चल्छन् चल्न
चाँडै चार चारवटा चार्ज चार्जमा चार्जर चार्टका चालु चाहनुहुन्छ चाहने चाहन्छ चाहिँ चाहिँदा चाहिँदैन चाहिए चाहिएको चाहिने चाहिन्छ चाहे चाहेको चित्र चित्रकलाको
चित्रको चित्रभित्रका चित्रलाई चित्रसहितका चित्रहरू चित्रहरूका चित्रहरूको चित्रहरूमा चित्रहरूमाथि चित्रहरूले चिनियाँ चिनो चिनोले चिनोसँग चिनोसहित चिनोहरू चिन्छ
चिन्दैन चिन्दैनौँ चिन्नुहुन्न चिन्ने चिन्ह चिन्हको चिन्हले चिन्हसहित चिन्हहरू चिह्न चुप चेक चेकको चेतावनी चेतावनीको चोरी चौंतीस चौडा च्याटमा च्यानल छ छओटा छनोट
छन् छलफल छलफलले छलफलहरू छाड्छ छानिए छानिएका छानिएकै छानिएको छानिन्छ छानियो छानेअनुसार छानेका छानेकाहरूले छानेको छानेर छान्छ छान्छन् छान्छु छान्दा छान्न छान्नका
छान्नुभएकाले छान्नुभएको छान्नुभयो छान्नुहुनेछ छान्नुहुन्छ छान्नुहोस् छान्ने छायाँ छिटो छुटाइए छुटाइएका छुटाइएको छुटाइयो छुटाउँछन् छुटाउन छुटेका छुटेको छुट्टै
छुट्याइन्छ छुट्याउँछन् छुट्याउन छुट्याउने छेउतिर छेउमा छेउमै छैन छैनन् छोटकरीमा छोटा छोटो छोट्याउन छोडिएका छोडिएको छोडिदिनुभयो छोडिदिन्छ छोडियो छोडेका छोडेर
छोड्छ छोड्छन् छोड्दा छोड्न छोड्नुभएकाले छोड्नुभएको छोड्नुभयो छोड्नुहुन्छ छोड्नुहोस् छोड्यो छोरो छौँ जडान जडानको जडानबिना जति जनताले जना जनाउँछ जनाउने जनाका
जनाबाट जनालाई जनाले जब जबरजस्ती जम्मा जम्मामा जरुरी जल्दै जवाफ जवाफअघि जवाफका जवाफको जवाफमा जवाफले जवाफसँगै जवाफहरू जवाफहरूसहित जसका जसको जसमा जसरी जसले जस्ता
जस्ताको जस्तै जस्तो जहाँ जहाँबाट जहाँसम्म जहाँसुकै जाँच जाँचकर्ता जाँचकर्तालाई जाँचकर्ताले जाँचकर्तासँग जाँचकर्तासम्म जाँचकर्ताहरू जाँचकर्ताहरूकहाँ
जाँचकर्ताहरूको जाँचकर्ताहरूलाई जाँचकर्ताहरूले जाँचका जाँचको जाँचपछि जाँचबाट जाँचबिना जाँचमध्ये जाँचमा जाँचलाई जाँचले जाँचसँग जाँचसँगै जाँचसम्म जाँचसहित
जाँचसहितको जाँचहरू जाँचहरूको जाँचहरूबाट जाँचहरूमध्ये जाँचहरूमा जाँचहरूलाई जाँचहरूसँगै जाँचिने जाँचिनेछन् जाँचिन्छ जाँचिन्छन् जाँचियो जाँचेको जाँचेर जाँच्छ
जाँच्छन् जाँच्दै जाँच्न जाँच्नुपर्छ जाँच्नुभयो जाँच्नुहुन्छ जाँच्नुहोस् जाँच्ने जाँच्यो जाँदा जाँदैछ जाँदैन जाँदैनन् जाति जान जानकारी जानकारीका जानाजान जानुअघि
जानुहुनेछ जानुहोस् जाने जानेका जानेको जान्छ जान्छन् जान्न जान्नुपर्ने जारी जिप जिपमा जिम्मेवारी जिल्ला जुन जुनसुकै जे जेबारे जो जोड जोडमा जोडहरू जोडहरूमा जोडिँदा
जोडिँदै जोडिँदैन जोडिए जोडिएका जोडिएकै जोडिएको जोडिएन जोडिएपछि जोडिएर जोडिन जोडिनुअघि जोडिनुपर्छ जोडिनुभएको जोडिनुहोस् जोडिने जोडिनेबित्तिकै जोडिन्छ जोडिन्छन्
जोडियो जोडिराख्नुहोस् जोडेको जोडेर जोडोस् जोड्छ जोड्न जोड्नुहोस् जोड्ने झण्डा झण्डाबाट झन्डा झन्डाबाट झुकावका टाँस्न टाँस्नुहोस् टाइप टाढा टाढाको टिक टिपिन्छ
टिपियो टिपेको टिपेर टिपोटहरू टिप्छ टिप्न टिप्नुहोस् टिप्ने टिप्पणी टिप्पणीका टिप्पणीको टिप्पणीमा टिप्पणीलाई टिप्पणीसहित टिप्पणीहरू टिप्पणीहरूका टिप्पणीहरूमा
टिप्पणीहरूसहित टीका टुक्रा टुक्राबारे टुक्राहरू टुङ्गिइसकेको टुङ्गिनुपर्छ टुटेको टुट्यो टेम्प्लेट टेम्प्लेटमा टोकन टोकनको टोकनहरू टोकरी टोली टोलीकहाँ टोलीका
टोलीको टोलीबाट टोलीभन्दा टोलीमा टोलीलाई टोलीले टोलीसँग टोलीहरू टोलीहरूकहाँ टोलीहरूका टोलीहरूको टोलीहरूमा टोलीहरूलाई टोलीहरूले ट्याबमा ट्याबमै ट्याबले ट्रान्सलेटर
ट्रान्सलेटरको ट्रान्सलेसन ट्रान्सलेसनमा ट्रान्सलेसनसँगै ट्रान्सलेसनसहित ट्र्याकिङ ठाउँ ठाउँको ठाउँमा ठाउँमै ठाउँलाई ठाउँहरूको ठीक ठूला ठूलो ठूलोदेखि ठेगाना
ठेगानामा ठेगानाले ठेगानासँग डाउनलोड डाउनलोडका डाउनलोडको डाउनलोडबाट डाउनलोडमा डाउनलोडहरू डाउनलोडहरूमा डाटा डिभाइडरलाई डेटा डोमेन ड्यास ड्यासबोर्ड ड्राफ्टको ढाँचा
ढाँचाअनुसार ढाँचाका ढाँचाको ढाँचाबाट ढाँचामध्ये ढाँचामा ढाँचाले ढाँचाहरू त तथा तथ्यले तथ्यसहित तथ्याङ्क तथ्याङ्कको तथ्याङ्कहरू तपाईं तपाईंका तपाईंकै तपाईंको
तपाईंलाई तपाईंले तपाईंसँग तय तयार तयारी तर तरिका तरिकाका तरिकाबाट तरिकाले तरिकासहित तरिकाहरू तरिकाहरूमा तर्क तर्फबाट तल तलका तलको तस्तै तस्बिर तस्बिरहरू तह तह-तह
तहभित्र तहलाई तहहरू ताकि तागालोग ताजा तान्नुहोस् तालाको तालिका तालिकाबाट तालिकामा ताल्चा तिनका तिनको तिनभित्र तिनभित्रका तिनमा तिनलाई तिनले तिनसँग तिनीहरू
तिनीहरूको तिनीहरूमा तिनीहरूलाई तिनीहरूसँग तिमीहरूलाई तिर ती तीन तीनपछि तीनले तीनवटा तीमध्ये तीर तुरुन्तै तुलना तुलनामा तेत्तीस तेस्रो तैपनि तोकेर तोक्न
तोक्नुहोस् तोक्ने तोड्ने त्यति त्यतिन्जेल त्यस त्यसअघिका त्यसअघिको त्यसका त्यसको त्यसपछि त्यसपछिका त्यसबाट त्यसभित्रका त्यसभित्रको त्यसमा त्यसमुनि त्यसलाई त्यसले
त्यससँगै त्यससहित त्यसै त्यसैको त्यसैले त्यस्तै त्यस्तो त्यहाँ त्यहाँका त्यहाँको त्यहाँबाट त्यहाँसम्म त्यही त्यहीँ त्यहीँबाट त्यो त्योभन्दा त्रुटि थप थपिँदै
थपिँदैछ थपिँदैन थपिए थपिएका थपिएको थपिएन थपिएपछि थपिन्छ थपिन्छन् थपियो थपेका थपेको थपेन थपेपछि थपेर थप्छ थप्छन् थप्दा थप्दै थप्न थप्नका थप्नुअघि थप्नुहुन्छ
थप्नुहोस् थप्ने थप्नेछौँ थप्यो थाई थाले थालेको थाल्छ थाहा थिए थिएन थिएनन् थिचिराख्दा थिचिराख्नुहोस् थिचेका थिचेपछि थिचेर थिच्छन् थिच्दा थिच्न थिच्नु थिच्नुहुनेछ
थिच्नुहुन्छ थिच्नुहोस् थियो थोप्ला थोप्लाको थोप्लाहरू थोप्लाहरूमा थोप्लाहरूमाथि थोप्लाहरूले थोप्लो थोप्लोको थोप्लोले थोरै दर्ता दर्शक दर्शकका दर्शकले दर्शकहरू
दर्शकहरूले दश दस दाँजेर दाँज्छ दाँज्न दाँज्नका दाबी दायरा दायाँतिर दायाँपट्टिको दायाँबाट दिँदा दिँदै दिँदैन दिँदैनन् दिइँदैन दिइए दिइएका दिइएको दिइएन दिइने
दिइन्छ दिइयो दिएको दिएन दिएपछि दिएमा दिएर दिएसम्म दिन दिन-दिन दिनका दिनको दिनदेखि दिनपछि दिनभन्दा दिनभित्र दिनमा दिनसँग दिनसम्म दिनुपर्छ दिनुपर्ने दिनुपर्नेछ
दिनुभएको दिनुभयो दिनुहुन्छ दिनुहोस् दिने दिनैपर्छ दिन्छ दिन्छन् दिन्छौँ दियो दियौं दुई दुईदेखि दुईले दुवै दुवैको दुवैतर्फ दुवैलाई दुवैले देखाइँदै देखाइँदैन
देखाइएका देखाइएको देखाइने देखाइन्छ देखाउँछ देखाउँछन् देखाउँछौँ देखाउँदै देखाउँदैन देखाउन देखाउनुको देखाउनुहुन्छ देखाउनुहोस् देखाउने देखाए देखाएको देखि देखिँदैछन्
देखिँदैन देखिए देखिएका देखिएको देखिएजस्तै देखिएन देखिने देखिन्छ देखिन्छन् देखियो देखियोस् देखून् देखेजस्तै देख्छ देख्छन् देख्दैन देख्दैनौँ देख्न देख्नुहुनेछ
देख्नुहुन्छ देख्ने देख्नेछ देख्नेछन् देश देशका देशलाई देशहरूको दोस्रो द्वारा धन्यवाद धमिलो धम्की धर्का धर्मशास्त्र धर्मशास्त्रका धर्सो धर्सोमा धेरै धेरैजसो
धेरैवटा ध्यान ध्वनि न नआइपुगेका नआइपुगेसम्म नआएका नआएसम्म नउठाई नक्सा नक्साका नक्साको नक्साबाट नक्सामा नक्साले नक्साहरू नखोलिएको नखोल्नुहोस् नगनिएका नगरिएका
नगरिएको नगरी नगरेका नगरेकाले नगरेसम्म नगर्न नगर्नुहोस् नगर्ने नग्नता नचाहिने नछानेका नछानेमा नछान्न नछान्नुहोस् नजान्ने नजिक नजिकका नजिकको नजिकै नजिकैको नजोडिएको
नतिजा नतिजामा नत्र नथपी नथिचेको नदिइएका नदिइएको नदिई नदिएको नदिन नदिनुहोस् नदिने नदी नदेखिए नदेखिएमा नदेखिएसम्म नदेखोस् नपठाइएसम्म नपठाउनुहोस् नपर्न नपर्ने
नपाएसम्म नपारेसम्म नपुगेका नपुगेको नपुगेर नपुगेसम्म नबदली नबनेको नबाँडिएसम्म नबेच्नुहोस् नभइरहेको नभए नभएका नभएकाका नभएकाले नभएको नभएमा नभएसम्म नभरिएका नभरिएको
नभेट्टाए नमस्ते नमागेसम्म नमिले नमुना नम्बर नम्बरको नम्बरपछि नम्बरभन्दा नम्बरले नम्बरसहितका नम्बरहरू नयाँ नयाँको नयाँमा नराखोस् नरोकी नरोजेसम्म नलगाइएको नलगाई
नलगेको नलिइएका नलेख्नुहोस् नवीकरण नसकिउन्जेल नसकिएका नसकिएको नसकिएसम्म नसकुन्जेल नसक्ने नसोधी नहुँदा नहुँदाका नहुँदासम्म नहुन नहुन्जेल नहोस् नाइँ नाघेर नाप्न नाम
नामका नामको नामबाट नामबिना नाममा नाममुनि नामले नामसहित नामहरू नामहरूको निःशुल्क निकालिए निकालिएको निकालिन्छ निकालेर निकाल्छ निकाल्दै निकाल्न निकाल्नुहोस् निगरानी
निजी निमन्त्रणा निमन्त्रणाद्वारा निमन्त्रणाबाट निमन्त्रणाले निम्ता निम्तो निम्तोका निम्तोको निम्तोद्वारा निम्तोबाट निम्तोमा निम्तोले नियम नियमबिना नियमले नियमहरू
निरन्तरता निर्णय निर्देशन निर्देशनहरू निर्देशिका निर्देशिकाका निर्देशिकाको निर्देशिकाबाट निर्देशिकामा निर्देशिकालाई निर्देशिकाले निर्देशिकासँग निर्देशिकासँगै
निर्देशिकाहरू निर्धारण निर्यात निलम्बन निलम्बित निलो निष्क्रिय निस्कन निस्कनुहोस् निस्कने निस्कन्छ नीति नीलो नेटवर्क नेटवर्कबाट नेटवर्कमा नेताका नेतासँग नेताहरू
नेपाली नै नोट नोटप्याड नोटप्याडजस्तो नोटप्याडमा नोटहरू पक्का पङ्क्ति पङ्क्तिको पङ्क्तिबाट पङ्क्तिमा पङ्क्तिले पङ्क्तिहरू पछाडि पछाडिदेखि पछि पछिका पछिको पछिबाट
पछिल्ला पछिल्लो पछिल्लोभन्दा पछ्याइरहन्छ पछ्याउँछ पछ्याउँछन् पछ्याउँदै पछ्याउन पछ्याउनुहोस् पछ्याउने पछ्याउनेछन् पछ्याउनेहरूले पछ्याएर पज पटक पटकमा पटक्कै पट्टी
पट्टीको पट्टीमा पट्टीले पट्टीहरूले पठाइँदै पठाइँदैन पठाइँदैनन् पठाइएका पठाइएको पठाइएन पठाइन्छ पठाइयो पठाइरहन्छन् पठाउँछ पठाउँछौँ पठाउँदै पठाउँदैन पठाउन पठाउनुभयो
पठाउनुहोस् पठाउने पठाए पठाएका पठाएको पठायो पठायौं पढिएका पढिन्छ पढियो पढेको पढ्छ पढ्छन् पढ्दै पढ्न पढ्नका पढ्नुहोस् पढ्ने पत्ता पत्रहरू पद पद-पद पदअनुसार पदका
पदकै पदको पदबाट पदबिना पदमा पदलाई पदले पदहरू पदहरूका पदहरूको पदहरूबाट पदहरूबारे पदहरूमा पदहरूमाथिका पदहरूलाई पदहरूले पनि पन्छाइए पन्छाइएका पन्छाइएको पन्छाइन्छ
पन्छाइन्छन् पन्छाइयो पन्छाउन पन्छाउनु पन्छाउनुहोस् पन्छाउने पन्ध्रवटा परमप्रभु परामर्शदातालाई परिचय परिवर्तन परिवर्तनअघि परिवर्तनको परिवर्तनपछि परिवर्तनबारे
परिवर्तनबिना परिवर्तनलाई परिवर्तनसहित परिवर्तनहरू परिवर्तनहरूका परिवार परीक्षण परे परेको पर्खँदै पर्खँदैन पर्खन पर्खनुपर्छ पर्खनुहोस् पर्खन्छ पर्खन्छन् पर्खाइमा
पर्खिँदै पर्खिन्छ पर्खिन्छन् पर्खिरहेका पर्खिरहेको पर्खेपछि पर्छन् पर्दैन पर्दैनन् पर्याप्त पस्ने पहिचान पहिले पहिलेका पहिलेकै पहिलेको पहिलेजस्तै पहिलो पहिलोबाट
पहिल्यै पहिल्यैदेखि पहुँच पहुँचको पहुँचबाहिर पहेँलो पहेँलो-सुन्तला पाँच पाँचमा पाँचसम्म पाइएका पाइरहन्छ पाइसकेपछि पाउँछ पाउँछन् पाउँदा पाउँदैन पाउँदैनन् पाउन
पाउनुभयो पाउनुहुनेछ पाउनुहुन्छ पाउनुहुन्न पाउनुहोस् पाउने पाउनेछन् पाऊन् पाए पाएका पाएको पाएपछि पाओस् पाठ पाठकहरूले पाठका पाठको पाठबाट पाठभित्रको पाठमा पाठमुनि
पाठसँग पाठसँगै पाठहरू पात्र पादटिप्पणी पाना पानामा पाप पायो पार पार्छन् पार्दै पार्न पार्नुहोस् पार्ने पालना पालैपालो पालो पास पासको पासवर्ड पासवर्डका
पासवर्डबिना पासवर्डमा पासवर्डले पासवर्डहरू पु पुगिसकेका पुगे पुगेका पुगेको पुगेन पुगेपछि पुग्छ पुग्छन् पुग्दा पुग्दैन पुग्न पुग्नुपर्ने पुग्नुभयो पुग्ने पुग्यो
पुराना पुरानो पुर्याइए पुर्याइनेछ पुर्याइनेछन् पुर्याइयो पुर्याउन पुऱ्याउन पुष्टि पुस्तक पुस्तक-पुस्तक पुस्तकअनुसार पुस्तकका पुस्तकको पुस्तकमध्ये पुस्तकमा
पुस्तकमै पुस्तकलाई पुस्तकले पुस्तकसम्म पुस्तकहरू पुस्तकहरूका पुस्तकहरूलाई पुस्तकालय पुस्तकालयका पुस्तकालयको पुस्तकालयबाट पुस्तकालयमा पूरा पूरै पूर्ववत
पूर्वावलोकन पूर्वावलोकनको पूर्वावलोकनमा पूर्वावलोकनले पृष्ठ पृष्ठका पृष्ठको पृष्ठबाट पृष्ठभूमि पृष्ठमा पृष्ठहरू पृष्ठहरूमा पेज पेजका पेजको पेजबाट पेजमा पेनड्राइभ
पेनड्राइभको पेनड्राइभमा पैंतीस पोर्चुगिज प्याटर्न प्रकार प्रकारका प्रकारको प्रकारसँग प्रकारहरू प्रकारहरूबाट प्रकाशकले प्रकाशन प्रकाशनका प्रकाशित प्रकाशितै
प्रक्रियाको प्रगति प्रगतिका प्रगतिको प्रति प्रतिक्रिया प्रतिक्रियाको प्रतिक्रियापछि प्रतिक्रियाबारे प्रतिक्रियाले प्रतिक्रियासहित प्रतिमा प्रतिलिपि प्रतिहरू
प्रतीक्षामा प्रत्येक प्रत्येकको प्रत्येकले प्रमाणित प्रमाणीकरण प्रयास प्रयासमा प्रयोग प्रयोगका प्रयोगमा प्रविष्टि प्रविष्टिमा प्रविष्टिलाई प्रशासक प्रशासकको
प्रशासकबाट प्रशासकलाई प्रशासकले प्रशासकहरू प्रशासकहरूले प्रश्न प्रश्नका प्रश्नको प्रश्नचिह्न प्रश्नपछि प्रश्नमा प्रश्नलाई प्रश्नले प्रश्नहरू प्रश्नहरूका
प्रश्नहरूको प्रश्नहरूबारे प्रश्नहरूमा प्रश्नहरूले प्रश्नोत्तरी प्रस्ताव प्राप्त प्रायः प्रिन्ट प्रेरित प्रोग्राम प्रोग्रामको प्रोग्रामरलाई प्रोजेक्ट प्लस
प्लेयरलाई फरक फरक-फरक फराकिलो फर्कँदा फर्कन फर्कनुहोस् फर्कन्छ फर्काइदिनेछ फर्काइदियो फर्काइयो फर्काउँछ फर्काउन फर्काउनुहोस् फर्किँदैन फर्किंदा फर्किए फर्किन
फर्किन्छ फर्कियो फर्केन फर्केर फाइल फाइलका फाइलको फाइलबाट फाइलबारे फाइलमध्ये फाइलमा फाइललाई फाइलसँग फाइलसहित फाइलहरू फाइलहरूबाट फाइलहरूमध्ये फाइलहरूमा फाइलहरूलाई
फाइलहरूसँग फारम फाराम फिर्ता फिल्टर फिल्टरबाहिर फिल्टरभन्दा फिल्टरसँग फिल्टरहरू फिल्टरहरूले फिल्ड फिल्डका फिल्डको फिल्डमा फिल्डहरू फिल्म फिल्ममा फिल्महरू फुटनोट
फेरि फेरिएको फोटो फोटोको फोन फोनका फोनको फोनबाट फोनबीच फोनमा फोनमै फोनलाई फोनले फोनसँग फोनहरू फोनहरूबीच फोनहरूले फोल्डर फोल्डरका फोल्डरको फोल्डरमा फोल्डरलाई
फोल्डरहरू फोल्डरहरूमा फ्याँक्छ फ्याँक्नुहोस् फ्याँक्ने बङ्गाली बचाउन बजाइएको बजाइयो बजाउँछ बजाउन बजाउनुभएको बजाउनुहोस् बजाउने बजाएर बजिरहेको बजिसक्यो बज्छ बज्छन्
बज्दा बज्दै बज्दैछ बज्दैन बज्न बटन बटनमा बटनले बटनहरूको बटनहरूले बढाइराख्छन् बढाउन बढाउने बढियो बढी बढीदेखि बढीमा बढेको बढेन बढ्छ बढ्छन् बढ्दै बढ्न बढ्नुहोस्
बढ्ने बढ्यो बताउँछ बताउँछौँ बताउनुहोस् बताएको बत्तीस बत्तीसलाई बदलिँदा बदलिँदैछ बदलिँदैन बदलिँदैनन् बदलिए बदलिएका बदलिएको बदलिएजस्तै बदलिएन बदलिनुपर्छ बदलिने
बदलिनेछन् बदलिन्छ बदलिन्छन् बदलियो बदलेको बदलेर बदल्छ बदल्छन् बदल्दा बदल्दै बदल्न बदल्नका बदल्नुपर्छ बदल्नुभयो बदल्नुहुन्छ बदल्नुहोस् बदल्ने बदल्यो बनाइएका
बनाइएको बनाइयो बनाउँछ बनाउँछन् बनाउँदा बनाउँदै बनाउँदैछ बनाउन बनाउनुपर्नेछ बनाउनुभएको बनाउनुभयो बनाउनुहुने बनाउनुहुनेछ बनाउनुहुन्छ बनाउनुहोस् बनाउने बनाऊ बनाऊँ
बनाए बनाएका बनाएको बनाएजस्तै बनाएर बनायो बने बनेका बनेको बनेन बन्छ बन्छन् बन्द बन्दै बन्दैन बन्यो बरु बर्मेली बस्नुहोस् बहुवचन बाँकी बाँडिएको बाँडिन बाँडिनेछ
बाँडिन्छ बाँडिन्छन् बाँडियो बाँडे बाँडेर बाँड्छ बाँड्छन् बाँड्दैन बाँड्न बाँड्नुहोस् बाँड्ने बाइबल बाइबलका बाइबलको बाइबलजस्तै बाइबलबाट बाइबलबारे बाइबलमा बाइबललाई
बाइबलले बाइबलसँग बाइबलसँगै बाइबलहरू बाइबलहरूबाट बाइबलहरूमा बाइबलहरूले बाकस बाकसका बाकसमा बाकसलाई बाकसले बाट बाटो बाटोको बाटोमा बादल बादलले बायाँ बारम्बार बारले
बारे बारेमा बालबालिकासँग बाहिर बाहिरका बाहिरको बाहिरिएकाले बाहिरी बिक्रीका बिग्रिएका बिग्रिएकाले बिग्रिएको बिग्रियो बितेको बित्तिकै बिन बिना बिन्दु बिन्दुको
बिन्दुपछि बिन्दुमा बिन्दुले बिन्दुहरू बिर्सनुभयो बिर्सन्छ बिर्सेर बिलका बिल्ड बिल्डलाई बिस्तारै बीचको बीचमा बुँदा बुझाइएको बुझाउँछ बुझाउनुहोस् बुझाउने बुझाएको
बुझिने बुझे बुझेँ बुझें बुझेमा बुझोस् बुझ्छन् बुझ्न बुझ्नुभयो बुझ्ने बुलबुला बेच्न बेर बेरसम्म बेला बेलाको बेवास्ता बैजनी बोकेको बोकेर बोक्छ बोक्न बोलिएको
बोलिन्छ बोलियो बोली बोलीको बोलेजस्तै बोलेपछि बोलेर बोल्छन् बोल्न बोल्नुअघि बोल्नुको बोल्नुहोस् बोल्ने बोल्नेछन् ब्याक ब्याकअप ब्याकअपका ब्याकअपको ब्याकअपबाट
ब्याकअपमा ब्याकअपलाई ब्याकअपले ब्याट्री ब्राउजर ब्राउजरको ब्राउजरमा ब्राउजरले ब्रिफ ब्लक भइरहेका भइरहेको भइरहेमा भइसकेका भइसकेको भइसकेपछि भइसक्यो भए भएका भएकाले
भएकै भएको भएजस्तै भएदेखिको भएन भएनन् भएपछि भएर भएसम्म भङ्ग भजन भजनका भजनमा भजनसंग्रह भट्टीझैँ भण्डारण भनिँदैन भनिए भनिएका भनिएकाले भनिएको भनिन्छ भनियो भनिसकेपछि
भनी भने भनेका भनेको भनेजस्तै भनेपछि भनेभन्दा भनेर भन्छ भन्छन् भन्दा भन्दैन भन्न भन्नु भन्नुपरेमा भन्नुपर्छ भन्नुपर्ने भन्नुभएको भन्नुभयो भन्नुहुन्छ भन्नुहोस्
भन्ने भन्नेमा भन्नेसहित भन्नैपर्छ भन्यो भयो भयोले भर भरपर्दो भरिएको भरिन्छ भरियो भरोसा भर्खरै भर्छ भर्नका भर्नुहोस् भर्ने भविष्यको भाग भाग-भाग भागका भागकै भागको
भागबाट भागबारे भागमा भागलाई भागले भागसँग भागसँगै भागहरू भागहरूका भागहरूको भागहरूबाट भागहरूबीच भागहरूमा भागहरूलाई भाषा भाषाअनुसार भाषाका भाषाको भाषाबाट भाषामा
भाषालाई भाषाले भाषासँग भाषासहित भाषाहरू भाषाहरूका भाषाहरूको भाषाहरूबाट भाषाहरूमा भाषाहरूलाई भाषाहरूले भाषाहरूसँग भाषाहरूसहित भिडियो भिडियोले भिडियोहरू
भिडियोहरूको भित्र भूमिका भूमिकाका भूमिकाको भूमिकामा भूमिकाले भूमिकासहित भूमिकाहरू भेट भेटाउन भेटिए भेटिएका भेटिएको भेटिएन भेटिन्छन् भेटियो भेटेनौँ भेटेनौं भेट्छ
भेट्छन् भेट्टाउँछ भेट्टाउन भेट्टायो भेट्दा भेट्नुहुनेछ भेट्नुहुन्छ भेट्नुहोस् भेट्यौँ भेलामा भोलि भोलिदेखि भ्रमण भ्वाइस म मण्डलीको मण्डलीमा मण्डलीलाई मतहरू मद्दत
मद्दतका मद्दतबिना मद्दतले मध्ये मन मनपर्ने मनमा ममा मलाई मसँग मस्यौदा मस्यौदाको मस्यौदामा मस्यौदासँग मस्यौदाहरू महत्त्वपूर्ण महिना महिना-महिना महिनाको महिनापछि
महिनापछिको महिनामा महिनाहरू महिनौंसम्म मा माइक्रोफोन माइक्रोफोनलाई मागिएन मागियो मागेको माग्छ माग्दैछ माग्न माग्नुभयो माग्नुहुन्छ माग्नुहोस् माग्यो मात्र माथि
माथिका माथिकै माथिको माथिबाट मान मानक मानहरू मानिन्छ मानिस मानिसलाई मानिसले मानिसहरू मानिसहरूका मानिसहरूको मानिसहरूलाई मानिसहरूले मान्य मापनको मार्कर मार्फत
मालिक मालिकलाई मालिकले मालिकसँग मासिक मिडिया मिति मितिसम्म मितिसम्मको मितिहरू मिनेट मिनेटको मिनेटपछि मिनेटभन्दा मिनेटभित्र मिनेटमा मिनेटमै मिनेटसम्म मिलाइएका
मिलाइएको मिलाइन्छ मिलाउँछ मिलाउन मिलाउनका मिलाउनुहोस् मिलाउने मिलेन मिलेनन् मिलेपछि मिलेर मिल्छ मिल्छन् मिल्दैन मिल्दो मिल्ने मिल्नेछन् मिल्नेहरू मिसाउँछ मुख्य
मुनि मुनिको मूल मूलको मेटाइँदैन मेटाइँदैनन् मेटाइएका मेटाइएको मेटाइएन मेटाइने मेटाइयो मेटाउँछ मेटाउँछौँ मेटाउँदा मेटाउँदै मेटाउन मेटाउनुअघि मेटाउनुहोस् मेटाउने
मेटायो मेटिँदैन मेटिएको मेटिएन मेटिन्छ मेटियो मेनु मेमोरी मेरा मेरो मेसिनले मेसेजबाट मैले मोबाइल मौन म्याद यताउता यतातिर यति यदि यन्त्र यन्त्रबाट यन्त्रमा
यन्त्रमै यन्त्रलाई यन्त्रले यन्त्रसहित यन्त्रहरू यन्त्रहरूको यन्त्रहरूमा यन्त्रहरूले यस यसअघिको यसका यसको यसपछि यसपछिका यसपछिको यसपटक यसबाट यसबारे यसबिना यसभन्दा
यसभित्र यसमा यसमाथि यसमाथिको यसमुनि यसमुनिको यसमै यसरी यसलाई यसले यससँग यसै यसैको यसैबाट यसैमा यसैले यसैसँग यस्ता यस्तो यहाँ यहाँका यहाँको यहाँतिर यहाँबाट यही
यहीँ यहीँबाट यात्रा याद यिनका यिनको यिनमा यिनलाई यिनै यी यीमध्ये यीलाई यीसँग यो योजना योजनाअनुसार योजनाको योजनाभन्दा योभन्दा यौन र रङ रङका रद्द रद्दी रहँदासम्म
रहन रहने रहन्छ रहन्छन् रहिरहन्छन् रहुन्जेल रहून् रहेका रहेको रह्यो राखिँदै राखिँदैन राखिए राखिएका राखिएको राखिएन राखिदेऊ राखिन्छ राखिन्छन् राखियो राखिरहन्छन्
राखिराख्छ राखेका राखेको राखेपछि राखेर राख्छ राख्छन् राख्दै राख्दैन राख्न राख्नलाई राख्नुअघि राख्नुपर्ने राख्नुभयो राख्नुहुन्छ राख्नुहोस् राख्ने रातो राम्ररी
राम्रा राम्रो राम्रोसँग राष्ट्रियता रिपोर्ट रिपोर्टको रिपोर्टलाई रिपोर्टले रिपोर्टहरू रिपोर्टहरूमा रिपोर्टहरूलाई रिफ्रेस रिलोड रिसेट रूप रूपमा रूपरेखा रूपरेखाका
रूपहरू रेकर्ड रेकर्डर रेकर्डरमा रेकर्डरले रेकर्डहरू रेकर्डिङ रेकर्डिङका रेकर्डिङको रेकर्डिङबीचको रेकर्डिङमा रेकर्डिङलाई रेकर्डिङले रेकर्डिङसँग रेकर्डिङसँगै
रेकर्डिङसहित रेकर्डिङहरू रेखा रेखाअनुसार रेखाको रेखाङ्कित रेखाचित्र रेखाभन्दा रेखाहरूले रेफरेन्स रोकाइ रोकिँदै रोकिए रोकिएको रोकिएपछि रोकिनुहोस् रोकिन्छ रोकियो
रोकिरहेको रोकेपछि रोकेर रोक्छ रोक्न रोक्नुहोस् रोक्ने रोजाइ रोजाइमा रोजाइहरू रोजिएको रोजेको रोज्छ रोज्दै रोज्न रोज्नुभयो रोज्नुहुन्छ रोज्नुहोस् रोडम्याप लक
लक्ष्य लक्ष्यको लक्ष्यतर्फ लक्ष्यभन्दा लक्ष्यले लक्ष्यसँग लक्ष्यसम्मको लगभग लगाइएका लगाइएको लगाइएन लगाइएर लगाइयो लगाउँछ लगाउँछन् लगाउन लगाउनुहोस् लगाए लगाएका
लगाएको लगाएर लगायौँ लग्यो लम्बाइ लाइन लाइनमा लाइनले लाइनहरूलाई लाइभ लाइसेन्स लाइसेन्सअन्तर्गत लाइसेन्सको लाइसेन्समा लाइसेन्सले लाइसेन्सहरू लाइसेन्सहरूमा लाई लागि
लागिरहेको लागू लागे लागेका लागेको लाग्छ लाग्दैन लाग्न लाग्यो लामो लायक लिँदा लिँदै लिइएकाहरूलाई लिइएन लिइयो लिइसक्यो लिएका लिएन लिएर लिङ्क लिङ्कका लिङ्कको
लिङ्कबाट लिङ्कमा लिङ्कमाथि लिङ्कमार्फत लिङ्कले लिङ्कहरू लिङ्ग लिन लिनुअघि लिनुपर्ने लिनुभएको लिनुभयो लिनुहुन्छ लिनुहोस् लिने लिन्छ लिन्छु लुकाइएको लुकाइनेछन्
लुकाइन्छन् लुकाइयो लुकाउँछ लुकाउन लुकाउनुहोस् लुकाएको लुकाएर लुकेको ले लेख लेखका लेखमा लेखसँगको लेखहरू लेखिएका लेखिएको लेखिएजस्तै लेखिदिन्छ लेखिन्छ लेखेका लेखेको
लेखेजस्तै लेखेपछि लेखेर लेख्छ लेख्छौं लेख्न लेख्नका लेख्नुहुन्छ लेख्नुहोस् लेख्ने लेख्यो लैजान लैजानुहोस् लैजान्छ लोकल लोकेसन लोकेसनको लोकेसनलाई लोड ल्याइँदै
ल्याइन्छन् ल्याउँछ ल्याउँछौं ल्याउँदै ल्याउन ल्याउनुपर्ने ल्याउनुहोस् ल्याउने ल्याएको ल्याङ्गक्वेस्टमा वक्ताहरूले वटा वरपर वरपरको वरिपरि वरिपरिका वर्ष वर्षमा
वस्तु वस्तुको वस्तुहरू वा वाक्य वाक्यमा वाक्यांश वास्तविक विकल्प विकल्पहरू विचार विचारहरूका विचाराधीन विज्ञापन विधि विधिको विन्डो विभाजकलाई विभाजन विभिन्न विवरण
विवरणमा विशेष विषयवस्तु विस्तृत वृत्त वेब वेबमा वेबसाइट वेबसाइटको वेबसाइटमा व्यक्ति व्यक्तिका व्यक्तिको व्यक्तिबाट व्यक्तिलाई व्यक्तिले व्यक्तिसँग व्यक्तिहरूका
व्यक्तिहरूसँग व्यवस्थापन व्यवस्थित व्यवहारका व्यवहारको व्यस्त व्याख्या शत्रुहरू शब्द शब्दका शब्दको शब्दकोश शब्दकोशका शब्दकोशको शब्दकोशमा शब्दकोशहरू शब्दकोशहरूमा
शब्दपछिको शब्दबाट शब्दबारे शब्दभन्दा शब्दभेद शब्दमा शब्दलाई शब्दले शब्दसँग शब्दसँगै शब्दसहित शब्दसूची शब्दहरू शब्दहरूका शब्दहरूको शब्दहरूबीचका शब्दहरूमध्ये
शब्दहरूमा शब्दहरूलाई शब्दहरूले शब्दहरूसँग शब्दहरूसहितका शीर्षक शीर्षकका शीर्षकको शीर्षकमुनि शीर्षकसँग शीर्षकहरू शीर्षकहरूको श्रेय श्रेयसहित श्रोता श्रोताको
श्रोताले श्रोताहरू श्रोताहरूको श्रोताहरूले सँग सँगको सँगै सं संग्रह संयोजक संयोजकले संरचना संसारका संस्करण संस्करणका संस्करणको संस्करणदेखि संस्करणबाट संस्करणमा
संस्करणलाई संस्करणले संस्करणसँग संस्करणसँगै संस्करणसहित संस्करणहरू संस्करणहरूमा संस्कृति संस्कृतिको संस्था संस्थाका संस्थाको संस्थाजस्तो संस्थाबाट संस्थाभित्रको
संस्थाभित्रै संस्थामा संस्थामै संस्थालाई संस्थाले संस्थासँग संस्थाहरू संस्थाहरूको संस्थाहरूबाट संस्थाहरूमा संस्थाहरूले संस्थाहरूसँग सकिँदैन सकिए सकिएका सकिएकामा
सकिएको सकिएन सकिएपछि सकिन सकिनुअघि सकिने सकिन्छ सकियो सकियोस् सकून् सकेको सकेन सकेनन् सकेनौँ सकेनौं सकेपछि सकेर सकेसम्म सकोस् सक्छ सक्छन् सक्दा सक्दैन सक्दैनन्
सक्दैनौँ सक्न सक्नुपर्छ सक्नुभएन सक्नुभएपछि सक्नुभयो सक्नुहुने सक्नुहुन्छ सक्नुहुन्न सक्नुहोस् सक्ने सक्नेछन् सक्नेभन्दा सक्याएर सक्रिय सङ्केत सङ्ख्या सङ्ख्यामा
सङ्ख्याले सङ्ख्याहरू सङ्गठन सच्याइएको सच्याउन सच्याउनुहोस् सजिलै सजिलो सञ्चालन सट्टा सत्र सदस्य सदस्यका सदस्यको सदस्यलाई सदस्यहरू सदस्यहरूको सदस्यहरूमा
सदस्यहरूलाई सदस्यहरूले सधैँ सधैँका सधैँझैँ सधैं सन्दर्भ सन्दर्भमा सन्दर्भलाई सन्दर्भले सन्देश सन्देशको सन्देशमा सन्देशसहित सन्देशहरू सफा सबै सबैका सबैको सबैभन्दा
सबैलाई सबैले सबैसँग समय समय-सूची समय-सूचीको समयदेखि समयमा समयमै समयसँगै समयहरू समयहरूले समर्थकहरूका समर्थन समस्या समस्याबारे समस्याहरू समाचारहरू समातेर समावेश
समीक्षकहरू समीक्षकहरूले समीक्षा समीक्षाहरू समुदाय समुदायका समुदायलाई समूह समूहका समूहको समूहबाट समूहमा समूहलाई समूहले समूहहरू समेटिएका समेटिएको समेटिने समेटियो
समेटिसक्यो समेट्छ समेट्छन् समेट्दैन समेट्न समेट्ने सम्झन्छ सम्झाउनुपर्ने सम्झाउनुहोस् सम्झिनुपर्दैन सम्पर्क सम्पादक सम्पादकमा सम्पादन सम्पूर्ण सम्बन्धित सम्भव
सम्भावित सम्म सम्मका सम्मको सम्ममा सम्हाल्ने सरिन्छ सरिसकेको सरेर सर्छ सर्छन् सर्त सर्तमा सर्तहरू सर्तहरूमा सर्दै सर्न सर्भर सर्भरबाट सर्भरमा सर्भरलाई सर्भरले
सर्भरसँग सर्यो सर्वाधिकार सल्लाहकार सल्लाहकारको सल्लाहकारले सल्लाहकारहरूलाई सहकर्मी सहमत सहयोगीको सहायक सहायकको सहायकबिना सहायकलाई सहायकले सहायता सहित सही साँचो
साँचोका साँचोको साँचोलाई साइटका साइन साइन-इन साझा साझेदार साट्छ साथमा साथी साथीको साथीबाट साथीलाई साथीले साथीसँग साथीहरू साथीहरूका साथीहरूको साथीहरूबाट
साथीहरूलाई साथीहरूसँग सादा साना सानो सानोदेखि सामग्री सामग्रीका सामग्रीको सामग्रीबाट सामग्रीबारे सामग्रीमा सामग्रीलाई सामग्रीसँगै सामग्रीहरूका सामान्य सामान्यतया
सामान्यभन्दा सामेल सारांश सारिँदैछ सारिँदैछन् सारिएको सारियो सारेर सार्छ सार्दा सार्दै सार्न सार्नुहोस् सार्ने सार्वजनिक सावधान सिंक सिंकमा सिङ्क सिधा सिधै
सिफारिस सिफारिसको सिफारिसहरू सिम सीमा सीमाबिना सु सुझाइएका सुझाउँछ सुझाउनुभएको सुझाव सुधार सुधारहरू सुधारिएको सुधारियो सुधार्न सुधार्नुभयो सुधार्नुहोस् सुधार्ने
सुनाइएको सुनाइयो सुनाउँछन् सुनाउन सुनाउनु सुनाउनुहोस् सुनाएको सुनिँदैन सुनिन्छ सुनिसकेपछि सुनून् सुने सुनेकै सुनेको सुनेर सुन्छ सुन्छन् सुन्दै सुन्दैछ सुन्दैन
सुन्न सुन्नका सुन्नको सुन्नुपर्ने सुन्नुभयो सुन्नुहुनेछ सुन्नुहुन्छ सुन्नुहोस् सुन्ने सुन्नेछन् सुन्यो सुरक्षित सुरक्षितले सुरु सुरुको सुरुदेखि सुरुमा सुरुवात
सुविधा सुसमाचार सूचना सूचनासहित सूचनाहरू सूची सूचीका सूचीको सूचीबाट सूचीमा सूचीले सूचीसँग सूचीहरू सूचीहरूबाट सूचीहरूमा सेकेन्ड सेकेन्डमा सेट सेटअप सेटिङ सेटिङमा
सेटिङहरू सेभ सेयर सेवा सेवालाई सेवाले सेवाहरू सोधिँदैन सोधिएकै सोधिएको सोधिने सोधिन्छ सोधे सोधेको सोधेपछि सोधेमा सोध्छ सोध्दा सोध्दैन सोध्न सोध्नुहोस् सोभन्दा
स्क्यान स्क्यानर स्क्यानरमा स्क्रिन स्क्रिनको स्क्रिनमा स्क्रिनमै स्क्रिनसट स्क्रोल स्टोर स्टोरबाट स्तम्भ स्तम्भको स्तम्भमा स्तम्भलाई स्तम्भसँग स्तम्भहरू स्थान
स्थानीय स्थायी स्थिति स्थिर स्पष्ट स्पेनिस स्प्रेडसिट स्प्रेडसिटका स्प्रेडसिटको स्रोत स्रोतको स्रोतबाट स्रोतमा स्रोतले स्रोतसँग स्रोतहरू स्वतन्त्र स्वरमा स्वाइप
स्वागत स्वागतमा स्वाभाविक स्वाहिली स्विच स्विचसहित स्विचहरू स्वीकार स्वीकार्य स्वीकृत स्वीकृति स्वीकृतिपछि हजुरबा-हजुरआमाका हटाइँदैन हटाइए हटाइएका हटाइएको हटाइएन
हटाइन हटाइन्छ हटाइन्छन् हटाइयो हटाउँछ हटाउन हटाउनुअघि हटाउनुभयो हटाउनुहोस् हटाउने हटाएका हटाएको हटायो हट्छ हट्दैन हट्नेछ हप्ता हप्ता-हप्ता हप्ताको हप्तादेखि
हप्ताभन्दा हप्तामा हप्तासम्म हराउँछ हराउँछन् हराउँदैन हराउनेछ हराए हराएको हराएमा हरायो हरियो हरेक हरेकका हरेकको हरेकबारे हरेकमा हरेकलाई हरेकले हल्का हाइलाइट
हाउसा हातैले हानि हानिकारक हामी हामीलाई हामीले हाम्रा हाम्रो हालका हालको हालै हाल्नुहोस् हिंसा हिजो हितोपदेश हितोपदेशका हिन्दी हिसाब हिस्सा हुँदा हुँदै हुँदैछ
हुँदैछन् हुँदैन हुँदैनन् हुन हुनुअघि हुनुपर्छ हुनुपर्ने हुनुभएको हुनुभएपछि हुनुभयो हुनुहुँदैन हुनुहुँदैनथ्यो हुनुहुनेछ हुनुहुन्छ हुनुहुन्न हुनुहोस् हुने हुनेछ
हुनेछन् हुनेबित्तिकै हुनैपर्छ हुन् हुन्छ हुन्छन् हे हेराइ हेरिसकेका हेरिसकेको हेरिहाल्नुहोस् हेरेर हेर्छ हेर्छन् हेर्छौं हेर्दै हेर्न हेर्नका हेर्नुपर्छ
हेर्नुहुन्छ हेर्नुहोस् हेर्ने हेर्यो हैन हो होइन होइनन् होस् होहल्ला ह्यान्डल
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['bn'] from regexp_split_to_table(btrim($w$
অংশ অংশকে অংশগুলো অংশগুলোই অংশগুলোতে অংশগুলোর অংশটি অংশটিতেই অংশটির অংশটুকু অংশীদার অংশে অংশের অক্ষর অক্ষরে অক্ষরের অগ্রগতি অগ্রগতির অঙ্ক অঙ্কের অজানা অডিও
অডিওতে অডিওর অডিওসহ অথবা অথেনটিকেটর অথেনটিকেটরে অথেনটিকেটরের অধিকার অধিকারের অধীনে অধ্যয়ন অধ্যয়নে অধ্যয়নের অধ্যায় অধ্যায়গুলো অধ্যায়টি অধ্যায়ে অধ্যায়ের
অনলাইনে অনানুষ্ঠানিকভাবে অনুগ্রহ অনুচ্ছেদ অনুচ্ছেদের অনুবাদ অনুবাদক অনুবাদকও অনুবাদকদের অনুবাদকরা অনুবাদকের অনুবাদকেরা অনুবাদগুলো অনুবাদসহ অনুবাদে অনুবাদের
অনুমতি অনুমতিও অনুমতির অনুমতিসহ অনুমান অনুমোদন অনুমোদনের অনুমোদিত অনুযায়ী অনুরোধ অনুরোধগুলো অনুরোধগুলোসহ অনুরোধটি অনুরোধে অনুরোধের অনুসরণ অনুসরণকারীদের অনুসরণের
অনেক অনেকক্ষণ অনেকবার অন্তত অন্তর্ভুক্ত অন্য অন্যকে অন্যগুলো অন্যগুলোতে অন্যগুলোর অন্যটি অন্যটিতে অন্যটির অন্যদের অন্যভাবে অন্যরা অন্যান্য অন্যায় অন্যের অপরের
অপারেশনস অপেক্ষমাণ অপেক্ষা অপেক্ষায় অপেক্ষার অপেক্ষারত অফলাইন অফলাইনে অফলাইনেও অফলাইনের অবশ্যই অবস্থা অবস্থায় অবস্থার অবাধে অভিধান অভিধানগুলোতে অভিধানটি
অভিধানে অভিধানের অভিমুখিতার অর্থ অর্থও অর্থসহ অর্থে অর্ধেক অর্ধেকের অসম্পূর্ণ অস্পষ্ট অ্যাকাউন্ট অ্যাকাউন্টকে অ্যাকাউন্টটি অ্যাকাউন্টে অ্যাকাউন্টের অ্যাক্সেস
অ্যাডমিন অ্যাডমিনকে অ্যাডমিনরা অ্যাডমিনের অ্যান্ড্রয়েড অ্যাপ অ্যাপটি অ্যাপটিকে অ্যাপে অ্যাপেই অ্যাপের আঁকবেন আঁকা আঁকার আঁকুন আঁটে আইকন আইকনটি আইটেম আইটেমটি
আইডি আইফোন আউট আউটের আওয়াজ আকার আকারে আক্রমণ আগামীকাল আগুন আগে আগেই আগেও আগের আগেরটিতে আগেরটির আঙুল আচরণের আছে আছে-তে আছেন আজ আজকের আট আটকে আঠারো আত্মক্ষতি
আত্মা আদর্শ আদান-প্রদান আনছে আনতে আনবে আনব্লক আনব্লকও আনা আনার আনি আনুন আনে আপ আপডেট আপত্তিকর আপনাকে আপনার আপনারগুলো আপনারটা আপনারটি আপনি আপনিই আপনিও আপলোড
আপলোডটি আপলোডে আপলোডের আপাতত আবশ্যক আবশ্যিক আবার আবারও আমন্ত্রণ আমন্ত্রণটি আমন্ত্রণটিই আমন্ত্রণে আমন্ত্রণের আমন্ত্রিত আমরা আমহারিক আমাকে আমাদের আমার আমি আমি-তে
আর আরও আরবি আরেকজন আরেকজনকে আরেকটি আরেকবার আর্কাইভ আলাদা আলাদাভাবে আলোচনা আশেপাশের আসছে আসতে আসবে আসল আসা আসার আসুন আসে আসেনি ই ইংরেজি ইংরেজি-তে ইংরেজিতে ইচ্ছা
ইচ্ছামতো ইতিমধ্যে ইতিমধ্যেই ইতিহাস ইতিহাস-এ ইতিহাসে ইতিহাসেও ইন ইনবক্স ইনভয়েসের ইনস্টল ইনি ইন্টারনেট ইন্টারনেটে ইন্টারনেটের ইন্দোনেশীয় ইমপোর্ট ইমপোর্টের ইমেইল
ইমেইলটি ইমেইলে ইমেইলের ইমেল ইমেলও ইমেলটি ইমেলে ইমেলেও ইমেলের ইম্পোর্ট ইম্পোর্টার উইন্ডো উচিত উঠিয়াছে উত্তর উত্তর-এ উত্তরগুলো উত্তরটি উত্তরসহ উত্তরে উত্তরের
উদাহরণ উদ্দেশ্য উদ্দেশ্যে উন্মুক্ত উপকরণ উপকরণও উপকরণকে উপকরণটি উপকরণটিকে উপকরণে উপকরণের উপর উপরে উপরের উপায় উপায়গুলো উপায়গুলোতে উপায়টি উপায়ে উপায়ের
উপেক্ষা উল্টাতে উল্লেখ উল্লেখসহ উৎস উৎসাহ উৎসে উৎসের এ এঁর এই এইমাত্র এও এক এক-দুই একই একইভাবে একজন একজনই একজনকে একজনের একটা একটি একটিই একটিকে একটিতে একটির একটু
একত্রিশ একদম একবার একবারই একবারে একমাত্র একসাথে একা একাই একাধিক একে একেবারে একেবারেই একের এক্সপোর্ট এখন এখনই এখনও এখনকার এখনো এখান এখানকার এখানে এখানেই এগিয়ে
এগিয়েছে এগুলো এগুলোকে এগুলোতে এগুলোর এগুলোরও এগোচ্ছে এগোতে এগোনো এগোনোর এগোয় এগোয়নি এজেন্ট এজেন্টকে এজেন্টে এজেন্টের এটা এটাই এটাতে এটি এটিই এটিও এটিকে এটিতে
এটির এড়িয়ে এত এতে এদিকে এনে এন্ট্রি এন্ট্রিতে এবং এবার এবারের এভাবে এমন এমনকি এর এরই এরপর এলে এসে এসেছিলেন এসেছে এসেছেন ঐচ্ছিক ও ওই ওঠে ওপর ওপরে ওপরের ওয়েব
ওয়েবসাইট ওয়েবসাইটে ওয়েবসাইটের ওয়েবে কখন কখনও কখনো কঠিন কণ্ঠ কণ্ঠে কত কতগুলো কতজন কতটা কতদূর কথা কথাগুলো কথাটি কথায় কথার কথাসহ কথোপকথন কনসালট্যান্ট
কনসালট্যান্টের কপি কপিও কপিটি কপিতে কপিরাইট কবে কবের কম কমলা কমিউনিটি কম্পিউটার কম্পিউটারে কম্পিউটারের কয়টি কয়েক কয়েকটি কয়েকটির করছিলেন করছে করছেন করত করতে
করতেই করব করবে করবেন করলে করলেই করা করাই করাটা করাটি করায় করার করি করিয়ে করুক করুন করুন-এ করে করেই করেছি করেছিল করেছিলেন করেছে করেছেন করেন করেননি করেনি করো
কর্তৃপক্ষকে কর্মদিবসের কর্মশালার কলাম কলামগুলো কলামটি কলামে কলামের কাউকে কাকে কাছ কাছাকাছি কাছে কাছেই কাছের কাজ কাজ-এ কাজকে কাজগুলো কাজটি কাজটিকে কাজসহ কাজে
কাজের কাটতে কাটা কাটুন কাঠামো কাঠামোটি কাদের কানেক্ট কানেক্টেড কার কারও কারণ কারণটি কারণসহ কারণে কারা কারো কার্ড কার্ডটি কার্ডে কার্ডের কাল কি কিছু কিছুই
কিছুক্ষণ কিছুক্ষণের কিছুটা কিছুর কিনা কিনারা কিন্তু কিসে কী কীভাবে কীসে কীসের কুয়া কে কেউ কেউ-তে কেও কেটে কেন কেবল কেমন কোড কোডই কোডটি কোডটির কোডে কোডেই কোডের
কোণের কোথা কোথাও কোথায় কোন কোনগুলো কোনটি কোনটির কোনো কোনোটি কোনোটিই কোয়েস্ট ক্যাপশন ক্যামেরা ক্যামেরায় ক্যামেরার ক্যালকুলেটর ক্যালকুলেটরে ক্রম ক্রমানুসারে
ক্রিয়া ক্লিক ক্লিপ ক্লিপটি ক্ষতি ক্ষতিকর খণ্ড খবর খসড়া খসড়াগুলো খসড়াটি খসড়ায় খসড়ার খাটবে খাটে খাতা খালি খুঁজছে খুঁজতে খুঁজি খুঁজুন খুঁজে খুব খুলছে খুলতে
খুলবে খুললে খুলুন খুলে খুলেছেন খোঁজ খোঁজা খোঁজাকে খোঁজার খোঁজে খোলা খোলার খোলে খোলেন খোলেননি খোলেনি গণনা গণ্য গত গতকাল গতবার গতি গতিতে গরমিল গল্প গল্পগুলো গাইড
গাইডগুলো গাইডের গাঢ় গান গানের গিয়ে গিয়েছিল গির্জায় গীত গীতসংহিতা গীতে গীতের গুচ্ছ গুচ্ছ-তে গুচ্ছগুলোতে গুচ্ছটি গুচ্ছে গুচ্ছের গুছিয়ে গুটিয়ে গুনছে গুনবে
গুরুত্বপূর্ণ গেছে গেছে-এ গেছে-তে গেছেন গেলে গেলেই গোনা গোনে গোপন গোপনীয়তা গোল গ্রহণ গ্রহণযোগ্য গ্রাম গ্লোব ঘটেছে ঘড়ি ঘড়িটি ঘড়িতে ঘণ্টা ঘণ্টায় ঘণ্টার ঘর ঘরে
ঘুরতে ঘুরে ঘৃণা ঘোরে চওড়া চরিত্র চলছে চলছে-এ চলতে চলবে চলার চলে চলেছে চাইছে চাইতে চাইবে চাইলে চাওয়া চান চাপ চাপতে চাপবেন চাপলে চাপলেই চাপা চাপার চাপুন চাপেন
চাবি চাবিই চাবিটি চাবির চায় চার চারটি চারপাশটা চারপাশে চার্জারের চার্জে চার্টের চালাতে চালান চালান-এ চালানো চালানোর চালায় চালিয়ে চালু চিত্রকর্ম চিনি চিনে
চিরতরে চিহ্ন চিহ্নগুলো চিহ্নটি চিহ্নটিতে চিহ্নটির চিহ্নসহ চিহ্নিত চিহ্নে চিহ্নের চীনা চুপচাপ চুরি চুলার চূড়ান্ত চেক চেকটি চেকার চেনা চেনে চেনেন চেপে চেয়ে
চেয়েছিলেন চেয়েছে চেয়েছেন চেষ্টা চেষ্টায় চেহারা চোখের চৌত্রিশ চ্যাটে ছবি ছবিগুলো ছবিগুলোতে ছবিগুলোর ছবিটি ছবিতে ছবির ছয় ছয়টি ছাড়া ছাড়াই ছাড়াও ছায়াযুক্ত
ছিল ছিলেন ছেড়ে ছেলে ছোট জড়িত জড়ো জন জনের জন্য জন্যও জবাবে জমা জমিয়ে জরুরি জাতিসত্তা জাতীয়তা জানতে জানা জানাই জানাচ্ছেন জানাতে জানান জানান-এ জানানো জানানোর
জানাবেন জানায় জানায়নি জানার জানি জানিয়ে জানিয়েছি জানিয়েছে জানিয়েছেন জানে জানেন জায়গা জায়গাটির জায়গায় জায়গার জিজ্ঞাসা জিজ্ঞেস জিনিস জিনিসগুলো জিনিসটি
জিনিসটির জিনিসের জিপ জিপে জুড়ে জেলা জোড়ে জ্বলছে ঝুড়ি ঝুড়িটিতে ঝুড়িতে টাইপ টানুন টি টিক টিতে টিতেও টির টীকা টুকরো টুলবারের টেকেনি টেক্সট টেক্সটের টেনে টেবিল
টেবিলটি টেবিলে টেমপ্লেট টেমপ্লেট-এ টেমপ্লেট-ও টেমপ্লেটগুলো টেমপ্লেটগুলোর টেমপ্লেটটি টেমপ্লেটটির টেমপ্লেটে টেমপ্লেটের টোকেন টোকেনটি ট্যাবটি ট্যাবে ট্যাবেই
ট্রান্সলেশনও ট্রান্সলেশনের ট্রেতে ঠিক ঠিকমতো ঠিকানা ঠিকানাটি ঠিকানায় ডাউনলোড ডাউনলোডও ডাউনলোডে ডাউনলোডের ডান ডানদিকের ডিভাইস ডিভাইসও ডিভাইসকে ডিভাইসগুলো
ডিভাইসগুলোতে ডিভাইসটি ডিভাইসে ডিভাইসেই ডিভাইসের ডেটা ডোমেইন ড্যাশ ড্যাশবোর্ড ঢুকতে ঢুকে ঢেলে ঢোকা ঢোকার তখন তখনই তত ততক্ষণ ততগুলো ততজনকে ততবার তথ্য তবু তবুও তবে
তবেই তা তা-ই তাঁকে তাঁদের তাঁদেরও তাঁদেরটা তাঁর তাঁরা তাঁরাই তাঁরাও তাই তাকে তাকেও তাগালগ তাড়াতাড়ি তাতে তাতেই তাদের তাদেরও তার তারকা তারপর তারপরও তারিখ
তারিখগুলো তারিখে তারিখের তালা তালাবদ্ধ তালার তালিকা তালিকাটি তালিকাভুক্ত তালিকাভুক্তি তালিকায় তালিকার তাসহ তাহলে তিন তিনটি তিনভাবে তিনি তিনিই তীর তুলনা তুলনায়
তুলে তৃতীয় তৃতীয়ত তে তেত্রিশ তেমন তেমনই তেমনভাবে তৈরি তো তোমাদের তোলা ত্রুটিপূর্ণ ত্রুটির থাই থাকছে থাকতে থাকতেই থাকবে থাকবেন থাকলে থাকলেই থাকলেও থাকা থাকায়
থাকার থাকুক থাকুন থাকে থাকেন থামতেই থামলে থামাতে থামান থামান-এ থামানো থামাবেন থামায় থামালে থামিয়ে থামুন থামে থেকে থেকেই থেকেও থেমে থেমেছিল থেমেছে দরকার দরকার-এ
দরকারি দর্শক দর্শকরা দর্শকেরা দল দলও দলকে দলগুলো দলগুলোকে দলগুলোর দলটি দলনেতা দলনেতার দলে দলের দশ দাগ দাগগুলো দাগটি দাগে দাগের দাদা-দাদির দায়িত্ব দিই দিককে দিকে
দিকেই দিচ্ছেন দিতে দিতেই দিন দিন-এ দিনগুলো দিনে দিনের দিয়ে দিয়েই দিয়েও দিয়েছি দিয়েছে দিয়েছেন দিলে দিলেই দীর্ঘ দুই দুইভাবেই দুটি দুটিই দুটিরই দুটো দুটোই
দুটোকেই দুটোরই দুবার দূর দূরে দেওয়া দেওয়ার দেখছে দেখছেন দেখতে দেখবে দেখবেন দেখলে দেখা দেখাই দেখাচ্ছে দেখাতে দেখান দেখানো দেখানোর দেখাবে দেখায় দেখার দেখালে
দেখি দেখিয়ে দেখিয়েছে দেখুন দেখে দেখেছে দেখেছেন দেখেন দেন দেননি দেবে দেবেন দেয় দেয়নি দেশ দেশটি দেশের দ্বিতীয় দ্বিতীয়ত দ্বিতীয়বার দ্রুত ধন্যবাদ ধরতে ধরন
ধরনগুলো ধরনটি ধরনের ধরবেন ধরলে ধরা ধরুন ধরে ধর্ম ধাপ ধাপগুলো ধাপগুলোতে ধাপগুলোর ধাপটি ধাপটিকে ধাপে ধাপের ধারণ ধারণা ধীরে ধূসর নই নইলে নগ্নতা নজরদারি নজরে নতুন
নতুনটি নতুনতম নথি নন নবায়ন নমস্কার নমুনা নম্বর নম্বর-ব্যবস্থা নম্বর-ব্যবস্থাগুলো নম্বরটি নম্বরসহ নম্বরের নয় নষ্ট না না-আসা নাকি নাগাদ নাগালের নাম নামগুলো নামটি
নামসহ নামে নামেই নামের নি নিই নিক নিচ নিচে নিচের নিচ্ছে নিচ্ছেন নিজ নিজস্ব নিজে নিজেই নিজেকে নিজেদের নিজের নিজেরগুলো নিজেরটা নিতে নিন নিন-এ নিবন্ধ নিবন্ধগুলো
নিবন্ধটি নিবন্ধে নিবন্ধের নিয়ম নিয়মগুলো নিয়মাবলি নিয়মে নিয়মের নিয়ে নিয়েছিলেন নিয়েছে নিয়েছেন নিরাপদ নিরাপদে নির্দিষ্ট নির্দেশনা নির্দেশিকা নির্দেশিকাগুলো
নির্দেশিকাগুলোর নির্দেশিকাটি নির্দেশিকাটিকে নির্দেশিকায় নির্দেশিকার নির্ভর নিলে নিলেন নিশ্চিত নিষ্ক্রিয় নিষ্পত্তি নীতি নীরবতা নীরবতাও নীল নূ নূতন নেই নেওয়া
নেওয়াই নেওয়ার নেটওয়ার্ক নেটওয়ার্কটি নেটওয়ার্কে নেতৃত্ব নেন নেননি নেপালি নেব নেবে নেবেন নেয় নেয়নি নোট নোট-এ নোট-এর নোটগুলো নোটটি নোটপ্যাড নোটপ্যাডে
নোটপ্যাডের নোটসহ নোটিফিকেশন নোটিশ নোটে নোটের পঁয়ত্রিশ পছন্দ পছন্দও পছন্দে পটভূমি পড়তে পড়বেন পড়া পড়ার পড়ুন পড়ে পড়েন পতাকা পতাকায় পত্র পথ পথচলা পথের পদ
পদ-বিভাজন পদ-বিভাজনে পদগুলো পদগুলোতে পদগুলোর পদটি পদটিই পদে পদের পদেরই পদ্ধতি পদ্ধতি-তে পদ্ধতিগুলো পদ্ধতিগুলোতে পদ্ধতিটি পদ্ধতিতে পদ্ধতির পনেরোটি পয়েন্ট
পয়েন্টের পর পরই পরও পরপর পরবর্তী পরবর্তী-তে পরবর্তীতে পরামর্শ পরামর্শক পরামর্শককে পরামর্শদাতা পরামর্শদাতাদের পরামর্শদাতার পরিকল্পনা পরিকল্পনার পরিচয় পরিচালনা
পরিচালনার পরিচিতি পরিবর্তন পরিবর্তনগুলো পরিবর্তনটি পরিবর্তনসহ পরিবর্তনের পরিষেবা পরিষ্কার পরিসর পরীক্ষা পরীক্ষাটি পরে পরেও পরের পরেরগুলো পরেরটি পরেরটিকে পরেরটিতে
পরেরটির পরেরবার পর্তুগিজ পর্দায় পর্ব পর্বগুলো পর্বগুলোও পর্বগুলোতে পর্বগুলোর পর্বটি পর্বটিকে পর্বে পর্বের পর্যন্ত পর্যায় পর্যায়ে পর্যালোচক পর্যালোচকদের
পর্যালোচকরা পর্যালোচকের পর্যালোচনা পর্যালোচনাটি পর্যালোচনায় পর্যালোচনার পর্যালোচনাসহ পাঁচ পাই পাইনি পাওয়া পাওয়ার পাচ্ছি পাচ্ছে পাঠ পাঠকেরা পাঠাই পাঠাতে পাঠান
পাঠান-এ পাঠানো পাঠানোর পাঠাবেন পাঠায় পাঠায়নি পাঠিয়ে পাঠিয়েছি পাঠিয়েছে পাঠিয়েছেন পাঠে পাঠের পাঠ্যের পাতা পাতাটি পাতায় পাতার পাদটীকা পান পাপ পাবলিক পাবে
পাবেন পায় পার পারছি পারছে পারছেন পারবে পারবেন পারলে পারস্পরিক পারি পারিনি পারে পারেন পারেননি পারেনি পার্থক্য পালক পালা পাশাপাশি পাশে পাশেই পাশের পাস পাসওয়ার্ড
পাসওয়ার্ডও পাসওয়ার্ডে পাসওয়ার্ডের পিছনে পিছিয়ে পু পুরনো পুরাতন পুরো পুরোটা পুরোনো পুরোনোটি পুস্তক পুস্তকগুলোতে পুস্তকটি পুস্তকে পূরণ পূর্ণ পৃষ্ঠা পৃষ্ঠাগুলো
পৃষ্ঠাগুলোর পৃষ্ঠাটি পৃষ্ঠায় পৃষ্ঠার পেছনে পেছনের পেতে পেনড্রাইভ পেনড্রাইভটি পেনড্রাইভে পেনড্রাইভের পেয়ে পেয়েছি পেয়েছিল পেয়েছে পেয়েছেন পেরিয়ে পেরিয়েছে
পেলে পেলেই পেস্ট পৌঁছাতে পৌঁছাননি পৌঁছানো পৌঁছানোর পৌঁছাবে পৌঁছায় পৌঁছায়নি পৌঁছালে পৌঁছে পৌঁছেছে প্যাটার্ন প্যাটার্নটি প্রকাশক প্রকাশিত প্রকাশিতই প্রকাশের
প্রকাশ্য প্রক্রিয়ায় প্রচলিত প্রচলিতগুলো প্রজেক্ট প্রতি প্রতিটি প্রতিটিই প্রতিটিতে প্রতিটিতেই প্রতিটির প্রতিদিন প্রতিদিনের প্রতিবন্ধিতা প্রতিবার প্রতিবেদন
প্রতিবেদনগুলো প্রতিবেদনটি প্রতিবেদনটিকে প্রতিবেদনে প্রতিবেদনের প্রতিষ্ঠান প্রতিষ্ঠানকে প্রতিষ্ঠানটি প্রতিষ্ঠানের প্রত্যাখ্যাত প্রত্যাখ্যান প্রত্যেক প্রত্যেকে
প্রত্যেকের প্রথম প্রথমটি প্রথমবার প্রথমে প্রধান প্রবেশ প্রবেশাধিকার প্রবেশাধিকারের প্রভাবিত প্রমাণ প্রয়োগ প্রয়োজন প্রয়োজনীয় প্রয়োজনীয়গুলো প্রয়োজনের প্রশ্ন
প্রশ্ন-তে প্রশ্নও প্রশ্নগুচ্ছ প্রশ্নগুলো প্রশ্নগুলোর প্রশ্নটি প্রশ্নবোধক প্রশ্নে প্রশ্নের প্রসঙ্গসহ প্রস্তাব প্রস্তাবটি প্রস্তাবিত প্রস্তাবিতগুলো প্রস্তুত
প্রাচীনদের প্রায় প্রায়ই প্রাসঙ্গিক প্রিন্ট প্রিভিউ প্রিভিউতে প্রিভিউয়ের প্রেরিত প্রোগ্রাম প্রোগ্রামারকে প্রোগ্রামের প্লেয়ারকে ফটো ফর্ম ফলাফল ফলাফলে ফাঁকা
ফাঁকে ফাইল ফাইলগুলো ফাইলগুলোকে ফাইলগুলোতে ফাইলগুলোর ফাইলটি ফাইলসহ ফাইলে ফাইলের ফিরতি ফিরতে ফিরিয়ে ফিরে ফিল্টার ফিল্টার-এ ফিল্টারগুলো ফিল্টারে ফিল্টারের ফিল্ড
ফিল্ডগুলো ফিল্ডের ফেরাতে ফেরান ফেরান-এ ফেরানো ফেলতে ফেলবেন ফেললে ফেলা ফেলার ফেলি ফেলুন ফেলে ফেলেছে ফোন ফোনই ফোনকে ফোনগুলো ফোনগুলোকে ফোনগুলোর ফোনটি ফোনটিকেই ফোনে
ফোনেই ফোনের ফোল্ডার ফোল্ডারকে ফোল্ডারগুলো ফোল্ডারগুলোতে ফোল্ডারটি ফোল্ডারটির ফোল্ডারে ফোল্ডারের বই বইকে বইগুলো বইগুলোকে বইগুলোতে বইগুলোর বইটি বইটিকে বইটির বইয়ে
বইয়ের বক্তারা বছর বছরে বছরের বজায় বড় বড়জোর বত্রিশ বদল বদলাচ্ছে বদলাচ্ছেন বদলাতে বদলান বদলানো বদলানোর বদলাবে বদলাবেন বদলায় বদলায়নি বদলালে বদলিয়ে বদলে
বদলেছে বদলেছেন বদলের বন্ধ বন্ধু বয়স বরং বর্ণনায় বর্তমান বর্মি বলছেন বলতে বলতেও বলবে বলবেন বললে বলা বলাটি বলানো বলার বলুন বলুন-এ বলে বলেছিলেন বলেছে বলেছেন বলেন
বলেনি বসবে বসানো বসায় বসে বহন বহুবচন বা বাঁচাতে বাংলা বাইবেল বাইবেল-এ বাইবেলকে বাইবেলগুলো বাইবেলগুলোতে বাইবেলটি বাইবেলটিই বাইবেলে বাইবেলের বাইরে বাইরের বাকি
বাকিগুলো বাকিটা বাকিদের বাক্য বাক্যাংশ বাক্যে বাক্স বাক্সকে বাক্সগুলো বাক্সে বাছতে বাছাই বাছুন বাছে বাজবে বাজাননি বাজায় বাড়িয়া বাড়ে বাতিল বাদ বাধ্যতামূলক
বানাতে বানান বানানো বানানোর বানাবেন বানায় বানিয়েছে বানিয়েছেন বামে বার বারটি বারবার বারে বারের বার্তা বার্তাগুলো বার্তাটি বার্তায় বার্তার বার্তাসহ বিকল্প
বিকল্পগুলো বিকল্পটি বিক্রি বিক্রিও বিক্রির বিচার বিচ্ছিন্ন বিজ্ঞাপন বিনামূল্যের বিন্দু বিন্দুগুলো বিন্দুগুলোতে বিন্দুগুলোর বিন্দুটি বিন্দুর বিপক্ষেরা বিপদ বিপরীত
বিবরণ বিবরণে বিবেচনাধীন বিভাগ বিভাগটি বিভাগের বিভাজকটি বিভিন্ন বিরত বিল্ড বিল্ডটি বিশেষ বিশেষ্য বিশ্বাস বিশ্বের বিষয় বিষয়গুলো বিষয়বস্তু বিষয়বস্তুতে
বিষয়বস্তুর বিষয়ে বিষয়ের বিস্তারিত বিস্তারিতসহ বুঝতে বুঝলেন বুঝিয়ে বুঝেছি বুঝেছেন বৃত্ত বৃত্তটি বৃত্তটির বেআইনি বেগুনি বেগুনিটি বেছে বেছেছেন বের বেরিয়ে বেলুন
বেশ বেশি বেশিরভাগ বৈঠকে বোঝা বোঝানো বোঝায় বোঝে বোঝেন বোতাম বোতামগুলোর বোতামটি বোতামে ব্যক্তি ব্যক্তিকে ব্যক্তিগত ব্যক্তিটির ব্যক্তির ব্যবস্থা ব্যবহার ব্যবহারে
ব্যবহারের ব্যবহৃত ব্যস্ত ব্যাক ব্যাকআপ ব্যাকআপও ব্যাকআপগুলো ব্যাকআপটি ব্যাকআপে ব্যাকআপের ব্যাখ্যা ব্যাখ্যাটি ব্যাটারি ব্রাউজার ব্রাউজারে ব্রাউজারের ব্লক ব্লকটি
ভঙ্গ ভবিষ্যতের ভয়েস ভরসা ভরাট ভরে ভাগ ভাগকে ভাগগুলো ভাগগুলোকে ভাগগুলোতে ভাগগুলোর ভাগটি ভাগটিকে ভাগে ভাগের ভাঙবেন ভাঙা ভাঙুন ভাঙে ভাঙেন ভাবনা ভাবনার ভার্সনটি
ভালো ভালোভাবে ভাষা ভাষা-এ ভাষা-তে ভাষা-র ভাষাই ভাষাকে ভাষাগুলি ভাষাগুলো ভাষাগুলোকে ভাষাগুলোতে ভাষাগুলোর ভাষাগোষ্ঠী ভাষাটি ভাষাটিকে ভাষাটিতে ভাষাটির ভাষায় ভাষার
ভাষাসহ ভিডিও ভিডিওগুলো ভিডিওটি ভিডিওটির ভিডিওতে ভিডিওর ভিত্তিতে ভিন্ন ভিন্নভাবে ভুক্তি ভুক্তিতে ভুল ভুলভাবে ভুলে ভূমিকা ভূমিকা-তে ভূমিকাগুলো ভূমিকাটি ভূমিকায়
ভূমিকার ভেঙে ভেতর ভেতরে ভেতরেই ভেতরের ভোট মণ্ডলীর মত মতামত মতামতটি মতামতসহ মতামতের মতে মতো মতোই মধ্য মধ্যে মধ্যের মন মনে মনোযোগ মন্তব্য ময়লার মাইক্রোফোন
মাইক্রোফোনের মাইলফলক মাঝপথে মাঝে মাঝের মাঠে মাঠের মাত্র মাধ্যমে মানগুলো মানচিত্র মানচিত্র-এ মানচিত্রটি মানচিত্রে মানচিত্রের মানানসই মানায় মানিয়ে মানুষ মানুষকে
মানুষটি মানুষটির মানুষদের মানুষের মানে মাপকাঠিতে মাপতে মাপে মালিক মালিককে মালিকের মাস মাসে মাসের মিটে মিডিয়া মিনিট মিনিটের মিল মিলগুলো মিলবে মিললে মিলিয়ে মিলে
মুখে মুছতে মুছবেন মুছলে মুছুন মুছে মুহূর্তে মূল মূলটা মূলটি মেঘটি মেঘের মেনু মেনুতে মেনে মেমোরি মেয়াদ মেলানো মেলানোর মেলায় মেলে মেলেনি মেশানো মেশিনে মেষপালক
মেসেজে মোছা মোছার মোট মোটা মোটের মোবাইল ম্যাপ ম্যাপটি ম্যাপে ম্যাপের যখন যখনই যত যতক্ষণ যতগুলো যতজনকে যতটা যতবার যথেষ্ট যদি যা যা-ই যাঁকে যাঁকেই যাঁদের যাঁর
যাঁরা যাওয়া যাওয়ায় যাওয়ার যাকে যাকেই যাচাই যাচাই-এ যাচাইও যাচাইকারী যাচাইকারীদের যাচাইকারীরা যাচাইগুলো যাচাইগুলোতে যাচাইগুলোর যাচাইটি যাচাইয়ে যাচাইয়ের
যাচাইয়েরও যাচাইসহ যাচ্ছে যাতে যাত্রার যাদের যান যান-এ যাবে যাবেন যায় যায়নি যার যারা যিনি যুক্ত যুক্তি যে যে-ই যেকোনো যেকোনোটি যেকোনোটিতে যেখান যেখানে যেখানেই
যেগুলো যেগুলোতে যেটি যেতে যেদিন যেদিনের যেন যেভাবে যেমন যেসব যোগ যোগাযোগ যৌথ যৌন র রং রকম রঙিন রঙিনটি রঙের রঙেরটুকু রয়েছে রাখছেন রাখতে রাখবে রাখবেন রাখা রাখার
রাখুন রাখে রাখেন রাজি রায় রিপোর্ট রিপোর্টগুলো রিপোর্টটি রিপোর্টে রিফ্রেশ রিসেট রূপ রূপটি রূপরেখা রূপরেখার রেকর্ড রেকর্ডার রেকর্ডারে রেকর্ডিং রেকর্ডিংও
রেকর্ডিংগুলো রেকর্ডিংগুলোও রেকর্ডিংগুলোর রেকর্ডিংটি রেকর্ডিংটিতে রেকর্ডিংয়ে রেকর্ডিংয়ের রেকর্ডিংসহ রেকর্ডে রেকর্ডের রেখা রেখাগুলো রেখাটি রেখার রেখে রেখেছিল
রেখেছে রেখেছেন রোডম্যাপ লক লক্ষ লক্ষ্য লক্ষ্যে লক্ষ্যের লম্বা লম্বাটি লাইন লাইনগুলোকে লাইনটি লাইনে লাইব্রেরি লাইব্রেরিতে লাইব্রেরির লাইভ লাইসেন্স লাইসেন্সই
লাইসেন্সগুলো লাইসেন্সগুলোতে লাইসেন্সটি লাইসেন্সে লাইসেন্সের লাগছে লাগতে লাগবে লাগলে লাগান লাগানো লাগে লাল লিংক লিংকটি লিংকে লিংকের লিখতে লিখবে লিখবেন লিখলে লিখি
লিখুন লিখুন-এ লিখে লিখেছিলেন লিখেছে লিখেছেন লিঙ্ক লিঙ্গ লিডরা লুকাতে লুকান লুকানো লুকায় লুকিয়ে লেখা লেখাটি লেখায় লেখার লেখে লেখেন লেগেছে লোক লোকজন লোকজনকে
লোকদের লোকাল লোকে লোকেরা লোকেশন লোড শক্তিশালী শনাক্তকারী শব্দ শব্দই শব্দকে শব্দকোষ শব্দকোষে শব্দকোষের শব্দগুলো শব্দগুলোকে শব্দগুলোর শব্দটি শব্দটিকে শব্দটির
শব্দতালিকা শব্দভান্ডার শব্দসহ শব্দে শব্দের শর্ত শর্তগুলো শর্তাবলি শর্তে শাস্ত্র শাস্ত্রের শিগগিরই শিট শিরোনাম শিরোনামটি শিরোনামসহ শিরোনামহীন শিরোনামের শিশু শুধু
শুনছে শুনছেন শুনতে শুনবে শুনবেন শুনুন শুনুন-এ শুনে শুনেছে শুনেছেন শুরু শুরুতে শুরুর শেয়ার শেয়ারও শেষ শেষ-এ শেষটি শেষবার শেষে শেষের শোনা শোনাচ্ছে শোনান শোনানো
শোনায় শোনার শোনে শোনেন শ্রেণি শ্রোতা শ্রোতাদের শ্রোতার শ্রোতারা সং সংকলনে সংক্ষিপ্ত সংক্ষেপে সংখ্যক সংখ্যা সংখ্যাগুলো সংখ্যাটি সংখ্যায় সংখ্যার সংযুক্ত সংযোগ
সংযোগটি সংযোগে সংযোগের সংরক্ষণ সংরক্ষণের সংরক্ষিত সংশোধন সংশোধিত সংস্করণ সংস্করণই সংস্করণগুলো সংস্করণগুলোতে সংস্করণটি সংস্করণটিই সংস্করণসহ সংস্করণে সংস্করণের
সংস্করণেরই সংস্কৃতি সংস্কৃতির সংস্থা সংস্থাও সংস্থাকে সংস্থাগুলো সংস্থাটি সংস্থাতেই সংস্থায় সংস্থার সক্রিয় সঙ্গে সঠিক সতর্কচিহ্নসহ সতর্কবার্তা সদস্য সদস্য-তে
সদস্যকে সদস্যদের সদস্যরা সদস্যরাই সদস্যের সদাপ্রভু সন্ত্রাসে সপ্তাহ সপ্তাহে সপ্তাহের সপ্তাহেরও সব সবই সবকিছু সবগুলো সবগুলোর সবচেয়ে সবটা সবটাই সবশেষে সবসময় সবাই
সবাইকে সবার সবুজ সবুজগুলো সবুজটুকু সমন্বয়কারী সময় সময়ই সময়গুলো সময়চিহ্ন সময়চিহ্নই সময়চিহ্নগুলো সময়চিহ্নের সময়মতো সময়ে সময়েই সময়ের সমর্থকদের সমর্থন
সমস্যা সমস্যাগুলোতে সমস্যাটি সমস্যার সমাজ সমাজের সমাধান সমান সম্পন্ন সম্পর্কিত সম্পর্কে সম্পাদনা সম্পাদনার সম্পূর্ণ সম্প্রতি সম্প্রদায়ের সম্ভব সম্ভাব্য সরঞ্জাম
সরাতে সরান সরান-এ সরানো সরানোর সরাবেন সরায় সরালে সরাসরি সরিয়ে সরিয়েছিল সরিয়েছে সরিয়েছেন সরে সর্বশেষ সর্বশেষটিতে সর্বস্বত্ব সর্বোচ্চ সহ সহকর্মী সহকর্মীকে
সহকর্মীদের সহকর্মীর সহকর্মীরা সহকারী সহকারীকে সহকারীর সহজ সহজে সহজেই সহায়ক সহায়িকা সহায়িকাটি সহিংসতা সাইটে সাইটের সাইন সাইন-ইন সাইন-ইনের সাজান সাজানো সাড়া
সাথে সাথেই সাধারণ সাধারণত সাপ্তাহিক সাবধান সামনাসামনি সামনে সামনে-পেছনে সামনেও সাম্প্রতিক সারসংক্ষেপ সারাংশ সারি সারিগুলো সারিগুলোতে সারিগুলোর সারিটি সারিতে
সার্ভার সার্ভারকে সার্ভারে সার্ভারের সাহায্য সাহায্যকারীর সাহায্যে সাহায্যের সিঙ্ক সিদ্ধান্ত সিম সিলেক্ট সীমা সীমানা সীমার সু সুইচ সুইচগুলো সুইচসহ সুপারিশ সুবিধা
সুযোগ সুসমাচার সূত্র সেই সেকেন্ড সেকেন্ডে সেক্ষেত্রে সেখান সেখানকার সেখানে সেখানেই সেগুলো সেগুলোও সেগুলোকে সেগুলোতে সেগুলোর সেজন্য সেট সেটআপ সেটআপ-এ সেটও সেটগুলো
সেটি সেটিং সেটিংস সেটিংস-এ সেটিংসে সেটিও সেটিকে সেটিতে সেটির সেটিসহ সেটে সেবার সেভ সেভাবে সেভাবেই সেশন সোজা সোয়াইপ সোয়াহিলি স্ক্যান স্ক্যানার স্ক্যানারে
স্ক্রিন স্ক্রিনটি স্ক্রিনশট স্ক্রিনে স্ক্রিনের স্ক্রোল স্টাডি স্টোর স্টোরেজ স্তর স্তরকে স্তরগুলো স্তরে স্থগিত স্থানীয় স্থায়ী স্থির স্প্যানিশ স্প্রেডশিট
স্প্রেডশিটের স্বত্ব স্বাগত স্বাগতম স্বাভাবিক স্বাভাবিকের হওয়া হওয়াগুলোতে হওয়ার হচ্ছে হতে হতেই হন হবে হবেন হয় হয়তো হয়নি হয়ে হয়েছিল হয়েছে হয়েছেন
হলদে-কমলা হলুদ হলে হলেই হলো হাউসা হাতল হাতে হার হারানো হারাবে হারায় হারায়নি হারালে হারিয়ে হালকা হালনাগাদ হিতোপদেশ হিতোপদেশ-এর হিন্দি হিসাব হিসাবের হিসেবে
হুমকি হে হোন হোম হোমে হ্যাঁ হ্যালো
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['am'] from regexp_split_to_table(btrim($w$
ሁለተኛ ሁለተኛው ሁለተኛውን ሁለቱ ሁለቱም ሁለቱን ሁለቱንም ሁለት ሁለትን ሁሉ ሁሉም ሁሉና ሁሉንም ሁልጊዜ ሁኔታ ሁኔታና ሁኔታውን ሂንዲ ሂደቱ ሂደቱን ሂደት ሂደቶች ሂደቶችን ሂደቶችዎ ሄደዋል ሆነ ሆነው ሆን ሆኖ ለ ለሁለት ለሁሉም ለሌለ ለሌለው ለሌላ
ለሌሎች ለሕዝብ ለመሄድ ለመለካት ለመለወጥ ለመለወጥም ለመለጠፍ ለመላክ ለመላው ለመመለስ ለመመሪያው ለመመደብ ለመሙላት ለመምረጥ ለመምረጥና ለመምራት ለመምከር ለመሞከር ለመሥራት ለመረጃዎ ለመረጧቸው ለመሰረዝ ለመስማት ለመስማትና ለመስጠት ለመሸፈን
ለመቀላቀል ለመቀላቀልም ለመቀረጽም ለመቀየር ለመቀጠል ለመቃኘት ለመቅረጽ ለመቅረጽና ለመቅዳት ለመቆለፍ ለመቆጠብ ለመተርጎም ለመተው ለመናገር ለመከተል ለመከፋፈል ለመከፋፈልና ለመክፈት ለመውጣት ለመዝለል ለመዝጋት ለመደበቅ ለመድረስ ለመጀመሪያ ለመጀመር
ለመገልበጥ ለመገምገም ለመገናኘት ለመጋበዝ ለመግባት ለመግባትም ለመጠቀም ለመጠየቅ ለመጣው ለመጨመር ለመጨረስ ለመጨረስና ለመጨረሻ ለመጫን ለመጻፍ ለመጽሐፉ ለመጽሐፍ ለመፈለግ ለመፈተሽ ለመፍቀድ ለመፍጠር ለሙሉ ለሙሉው ለሚመጣ ለሚረዱበት ለሚቃኘው ለሚተረጉሙ
ለሚችለው ለሚያሳየው ለሚያነቡት ለሚያዘጋጁት ለሚያዩ ለሚያደርገው ለሚያደርጉ ለሚጥስ ለማለፍ ለማላቀቅ ለማመሳሰል ለማመን ለማምጣት ለማረጋገጥ ለማረጋገጫ ለማርትዕ ለማሳተም ለማሳየት ለማስለቀቅ ለማስቀመጥ ለማስተካከል ለማስተዳደር ለማስታወሻ ለማስታወሻው
ለማስወገድ ለማስጀመር ለማስገባት ለማሻሻል ለማቅረብ ለማቆም ለማቆየት ለማብራት ለማተም ለማኅበረሰቡ ለማነጻጸር ለማን ለማንሳት ለማንቀሳቀስ ለማንበብ ለማንበብና ለማንኛውም ለማከል ለማካተት ለማወቅ ለማውረድ ለማውረጃ ለማውጣት ለማዘጋጀት ለማዛወር ለማየት
ለማየትና ለማያነቡ ለማደስ ለማደግ ለማዳመጥ ለማዳመጥና ለማዳመጫ ለማድረግ ለማገናኘት ለማገዝ ለማገድ ለማጋራት ለማግኘት ለማግኘትና ለማጠናቀቅ ለማጣራት ለማጥበብ ለማጥፋት ለማጫወት ለማጽዳት ለምሳሌ ለምን ለምዕራፍ ለምዕራፎች ለሠራው ለረዳቱ ለረጅም
ለራሳቸው ለሰጡት ለስሪት ለሽያጭ ለቀረጻው ለቀረጻዎች ለቀጣዩ ለቁራጭ ለቁራጮች ለቁራጮችዎ ለቁጥሩ ለቁጥሮቻቸው ለቋንቋቸው ለቋንቋው ለቋንቋዎች ለቡድኑ ለቡድናቸው ለቡድን ለቡድንዎ ለቡድኖችዎ ለባለሥልጣናትም ለብሉይ ለብቻው ለተርጓሚዎች ለተሰጠው ለተከናወነ
ለተወሰነ ለተጨማሪ ለታሪኮች ለትርጉም ለአሁን ለአማካሪው ለአስተያየቱ ለአስተያየታቸው ለአንዱ ለአንዳንድ ለአንድ ለአውደ ለአዲሱ ለአዲስ ለአጋሮች ለአፍታ ለኢሜይልዎና ለእርስዎ ለእሱ ለእነሱ ለእነዚህ ለእያንዳንዱ ለካርታው ለክፍያ ለወራት ለወጣ ለውጡ
ለውጡን ለውጡንና ለውጥ ለውጥዎ ለውጦቻቸው ለውጦች ለውጦችና ለውጦችን ለውጦችዎ ለውጦችዎን ለውጭ ለዘለቄታው ለዚህ ለዚያ ለዛሬ ለየትኛው ለየትኞቹ ለደረጃው ለድረ ለድርጅቱ ለድርጅትዎ ለጊዜው ለግምገማ ለግብዣ ለጥቂት ለጥያቄዎቹ ለፕሮግራም ለፕሮግራሞች ሉህ
ሉሉ ሊሄዱ ሊሄድ ሊሆኑ ሊሆን ሊለውጠው ሊሉት ሊላክ ሊል ሊልክልዎት ሊመለስ ሊመረጡ ሊመርጠው ሊመርጥ ሊመጣ ሊሞላ ሊሞክሩት ሊሠራ ሊሠራው ሊረዳ ሊሰላ ሊሰማው ሊሰማዎት ሊሰረዝ ሊሰርዘው ሊሰርዙት ሊሰጠው ሊሰጡት ሊሰጡን ሊሰጣቸው ሊሰጥዎት ሊሰጧቸው
ሊሳሳቱበት ሊስማማ ሊሸጠው ሊቀለበስ ሊቀመጥ ሊቀር ሊቀርጸው ሊቀርጹት ሊቀበሉት ሊቀየር ሊቀይረው ሊቀይሩት ሊቀዱት ሊቀዳው ሊቀጥል ሊተው ሊታዩ ሊታይ ሊታገድ ሊነበቡ ሊነበብ ሊነግሩን ሊናገረው ሊናገር ሊንኩ ሊንኩን ሊንኩንም ሊንክ ሊንክን ሊንኮች ሊኖረው
ሊኖሩት ሊኖር ሊከተለው ሊከተሉት ሊከተሉትና ሊከፈት ሊከፋፈል ሊከፋፍሉት ሊከፋፍሏቸው ሊከፍተው ሊከፍቱት ሊከፍቷቸው ሊወርዱ ሊወርድ ሊወስድ ሊወገዱ ሊወገድ ሊዋሃድ ሊዘሉት ሊዘመን ሊዘጉት ሊዘጋጁ ሊዛወር ሊያመጣ ሊያመጣው ሊያመጧቸው ሊያረጋግጠው ሊያርትዑት
ሊያሳይዎት ሊያስተላልፈው ሊያስተሳስረው ሊያስተሳስር ሊያስገባቸው ሊያስገባው ሊያስገባዎት ሊያቆያቸው ሊያበራው ሊያበቃ ሊያነበው ሊያነቡት ሊያንቀሳቅሰው ሊያወርደው ሊያወርዳቸው ሊያየው ሊያዩት ሊያዩትና ሊያያቸው ሊያደርገው ሊያደርጉ ሊያደርጋቸው ሊያደርግ
ሊያደርጓቸው ሊያዳምጠው ሊያገኙ ሊያገኙት ሊያጋራው ሊያግዝዎት ሊያግድ ሊያጠናቅቀው ሊያጠናቅቅ ሊያጸናችሁ ሊያጽዷቸው ሊይዘው ሊይዝ ሊደረስበት ሊደርስ ሊገመገም ሊገናኝ ሊገኝ ሊጋሩ ሊጋራ ሊጋብዙት ሊጠቀሙበት ሊጠቀም ሊጠቀምበት ሊጠቀምባቸው ሊጠይቅ ሊጠይቋቸው
ሊጥል ሊፈትሸው ሊፈትሿቸው ላለ ላለመምረጥ ላለው ላለፉት ላሉ ላሉት ላላቸው ላንግክዌስት ላኩ ላክ ላዩት ላያካትት ላይ ላይም ላይኛው ሌላ ሌላኛው ሌላኛውን ሌላው ሌላውን ሌሎቹ ሌሎቹን ሌሎች ሌሎችም ሌሎችን ሌሎችንም ልቀይር ልብ ልንልካቸው ልከናል ልከዋል
ልኮ ልኳል ልዩነት ልጅ ልገምግመው ሐምራዊ ሐምራዊው ሐረጉን ሐሳብ ሐሳብና ሐሳብዎን ሐሳቦች ሐውሳ ሕዝቡ ሕገ ሕፃንን መሄድ መሆኑን መሆኑንም መሆናቸውን መሆን መሆንዎን መለኪያ መለወጥ መለየት መለያ መለያቸው መለያቸውም መለያው መለያውን መለያዎ መለያዎች
መለያዎን መለያዎንም መለያያ መለያያውን መለያዬን መለጠፍ መላኩ መላክ መላው መላውን መልሰው መልሱን መልሳቸው መልሴን መልስ መልስዎ መልስዎና መልስዎን መልሶ መልሶቹን መልሶች መልሶችዎ መልሷል መልቀቅ መልእክቱ መልእክቱን መልእክት መልእክትዎን መልእክቶቹን
መልእክቶች መልኩ መልክ መመለስ መመልከት መመሪያ መመሪያም መመሪያቸውን መመሪያና መመሪያው መመሪያውን መመሪያዎቹን መመሪያዎች መመሪያዎችና መመሪያዎችን መመሪያዎችንና መመዝገብ መመደብ መምረጥ መምረጥና መምራት መምከር መምጣት መሞከሩን መሞከር መሠረት መሠራት
መሣሪያ መሣሪያም መሣሪያቸው መሣሪያቸውን መሣሪያቸውንም መሣሪያና መሣሪያው መሣሪያዎ መሣሪያዎቻቸው መሣሪያዎቻቸውን መሣሪያዎች መሣሪያዎችን መሥራቱን መሥራት መሥራትም መሥራትና መሥራትዎን መረቡ መረቡን መረብ መረጃ መረጃው መረጃዎ መረጃዎቹ መረጃዎች
መረጃዎችዎን መረጡ መሪ መሪው መሪዎ መሪዎች መርጃ መርጃዎቹ መርጃዎቹን መርጃዎች መርጃዎችና መርጃዎችን መርጠዋል መርጠው መሰረዝ መሰየምና መሳል መሳቢያ መስመሩ መስመር መስመሮች መስማት መስራት መስኩን መስክ መስክን መስኮት መስኮቻቸውን መስኮች መስኮችን
መስጠት መስጠትና መሸጥ መሸጥም መቀላቀሉ መቀላቀሉን መቀላቀል መቀላቀልን መቀላቀያ መቀልበስ መቀረጽ መቀበሉን መቀበል መቀየሩ መቀየር መቀየርና መቀጠል መቁረጥ መቃኘት መቃኛው መቃኛውን መቅረጫው መቅረጫውን መቅረጹን መቅረጹንም መቅረጽ መቅረጽና መቅረጽዎን
መቅዳት መቆለፊያ መቆለፊያው መቆየቱ መበተን መብራቱን መብራት መብቱ መብቱን መብት መብቶች መብቶችዎን መተረኩ መተረኩን መተረክ መተርጎም መተው መተግበሪያ መተግበሪያም መተግበሪያና መተግበሪያው መተግበሪያውን መተግበሪያዎ መተግበሪያዎን መተግበር መታተም
መታየት መቻል መቼ መቼና መነሻ መናገር መንቀሳቀስ መንካት መንደር መንገድ መንገዶቹን መንገዶች መንገዶችን መንፈሴን መኖራቸውን መከተሉን መከተል መከፈት መከፋፈል መካከል መካከልም መክፈቱ መክፈት መወሰን መውሰድ መውጣት መውጫን መውጫውን መዘመን መዝለል
መዝሙር መዝሙሮች መዝገበ መዝገቡ መዝገቡን መዝገብ መዝገቦችን መዝጋት መዝግቦ መያዝ መያዣውን መደመር መደረግ መደበቅ መደበኛ መደገፍ መደጋገሙን መዳረሻ መጀመሩ መጀመሪያ መጀመሪያው መጀመር መገምገም መገናኘት መገናኘትዎን መጉዳት መጉዳትን መጋራቱ መጋበዝ
መጋበዝም መግለጫ መግለጫም መግለጫዎቻቸውን መግለጫዎች መግለጽ መግቢያ መግቢያም መግቢያና መግቢያው መግቢያዎ መግቢያዎችንና መግቢያዎን መግባት መጠሪያዎች መጠቀም መጠበቁን መጠበቅ መጠኑ መጠናቸው መጠን መጠንና መጠየቅ መጡ መጣያው መጣያውን መጥቀስ መጨመር
መጨረስ መጨረሻ መጨረሻው መጫን መጫንን መጻሕፍቱ መጻሕፍቱን መጻሕፍት መጻሕፍትም መጻሕፍትና መጻሕፍትን መጻሕፍትዎ መጻሕፍትዎን መጻፍ መጽሐፉ መጽሐፉን መጽሐፍ መጽሐፍም መጽሐፍና መፈለጉን መፈለጊያ መፈለግ መፈለግን መፈተሽ መፈተሽና መፍቀድ መፍቻ መፍቻው
መፍጠር መፍጠርና ሙሉው ሙሉውን ሙከራ ሙከራውን ሙከራዎች ሚሊ ሚሞሪ ሚስጥራዊ ሚና ሚናቸው ሚናቸውን ሚናቸውንና ሚናና ሚናው ሚናውን ሚናውንና ሚናዎ ሚናዎቹን ሚናዎቻቸውን ሚናዎቻቸውንና ሚናዎች ሚናዎችና ሚናዎችን ሚናዎን ሚዲያ ማለት ማለፉን ማለፍ ማመሳሰል
ማመን ማምጣት ማረጋገጥ ማረጋገጫ ማሰስ ማሰባሰብ ማሳለፍ ማሳሰቢያ ማሳወቂያዎች ማሳወቂያዎችን ማሳወቂያዎችንና ማሳወቂያዎችዎ ማሳየታቸውን ማሳየት ማሳያ ማስመጣት ማስመጣትዎ ማስቀመጡን ማስቀመጥ ማስተላለፍ ማስተላለፍና ማስተካከል ማስተካከያ ማስተካከያዎች
ማስተካከያዎችን ማስተካከያዎችዎን ማስተዳደሪያ ማስተዳደር ማስታወሻ ማስታወሻቸውን ማስታወሻን ማስታወሻው ማስታወሻውን ማስታወሻዎ ማስታወሻዎቹ ማስታወሻዎቹን ማስታወሻዎች ማስታወሻዎችና ማስታወሻዎችን ማስታወሻዎችንና ማስታወሻዎችዎ ማስታወሻዎን ማስታወቂያ
ማስታወቂያውን ማስኬድ ማስወገድ ማስጀመር ማስገቢያውን ማስገቢያዎ ማስገባቱን ማስገባት ማስጠንቀቂያ ማሻሻል ማሻሻልና ማሻሻያ ማሻሻያዎቹን ማቅረብ ማቆየቱን ማብሪያ ማብሪያዎች ማብራሪያ ማብራሪያውን ማብራት ማተም ማኅበረሰቡ ማኅበረሰቡና ማኅበረሰባቸው
ማኅበረሰብ ማነጋገር ማን ማንም ማንሳት ማንቀሳቀስ ማንበቡን ማንበብ ማንበብና ማንና ማንን ማንንም ማንኛቸውንም ማንኛውም ማንኛውንም ማከል ማከልና ማከማቻ ማከማቻው ማከማቻውን ማካፈል ማወቅ ማዋቀሪያ ማዋቀር ማውረዱ ማውረዱን ማውረድ ማውረድዎም ማውረዶቹን
ማውረዶችን ማዘመን ማዘመኛ ማዘጋጀት ማየት ማየትና ማያ ማይክሮፎኑ ማይክሮፎኑን ማይክሮፎን ማደስ ማዳመጥ ማዳመጥና ማድረሳቸውን ማድረስ ማድረግ ማገናኘት ማገናኛዎቹ ማገዝ ማገድ ማጋራቱ ማጋራቱን ማጋራት ማጋራትና ማጋራትን ማግኘቱን ማግኘት ማጠራቀሚያውን
ማጠቃለያ ማጠናቀቂያ ማጠናቀቅ ማጣሪያ ማጣሪያውን ማጣሪያዎቹ ማጣሪያዎቹን ማጣቀሻ ማጣቀሻው ማጣቀሻውን ማጣቀሻዎችን ማጥቃት ማጥናት ማጥፊያ ማጥፊያዎቹን ማጥፋት ማጫወቱን ማጫወት ማጫወቻ ማጽደቂያ ማጽደቅ ሜባ ም ምላሽ ምላሽዎ ምላሾች ምልክቱ ምልክቱን
ምልክቱንም ምልክት ምልክቶች ምርጫ ምርጫዎ ምርጫዎቹን ምርጫዎች ምርጫዎን ምሳሌ ምሳሌም ምሳሌን ምሳሌው ምስሉን ምስል ምትኬ ምትኬም ምትኬው ምትኬውን ምትኬዎ ምትኬዎች ምትኬዎችዎ ምትክ ምናሌ ምናልባት ምን ምንም ምንባብ ምንባቦቹ ምንባቦቹን ምንባቦች
ምንባቦችን ምንባቦችዎ ምንባቦችዎን ምንድን ምንጩ ምንጩን ምንጫቸው ምንጭ ምክር ምክሮች ምክንያቱ ምክንያቱም ምክንያቱን ምክንያቱንና ምክንያት ምክንያትዎ ምክንያትዎን ምክንያትዎንም ምዕራፍ ምዕራፍና ምዕራፍን ምዕራፎቹ ምዕራፎቹና ምዕራፎቹን ምዕራፎች
ምዕራፎችና ሞልቷል ሞክረው ሞክሮ ሠላሳ ሠሪዎ ሠራው ሠርተናል ሠርተዋል ሠርተው ሠርቶ ሠርቷል ሠንጠረዥ ሠንጠረዦች ሥልጣን ሥራ ሥራቸው ሥራቸውን ሥራና ሥራን ሥራው ሥራውም ሥራውን ሥራውንም ሥራውንና ሥራዎ ሥራዎም ሥራዎችን ሥራዎን ሥራዬ ሥር ሥዕሉን ሥዕል
ሥዕሎቹ ሥዕሎች ሦስተኛ ሦስቱ ሦስት ረሱት ረስተዋል ረስቶ ረቂቁን ረቂቅ ረቂቅዎ ረቂቆች ረቂቆችን ረቂቆችዎ ረዘም ረዳቱ ረዳቱን ረዳት ረድፉን ረድፍ ረድፎች ረጅሙ ረጅም ሩቅ ሪፖርቱ ሪፖርቱን ሪፖርቱንም ሪፖርት ሪፖርትዎን ሪፖርቶቹ ሪፖርቶቹን ሪፖርቶች
ሪፖርቶችን ራሱ ራሱን ራሴ ራስን ራስዎ ራስዎም ራስዎን ርቀት ርቆ ርቋል ርክክቡን ርክክብ ርዕሱ ርዕሱን ርዕስ ርዕሶቻቸው ርዕሶች ርዕሶችን ርዝመቱ ርዝመቱን ሰ ሰማያዊ ሰማያዊውን ሰምተው ሰረዞች ሰርዟል ሰብሮ ሰነዱ ሰነድ ሰነዶች ሰንጠረዡ ሰንጠረዥ ሰከንዱ
ሰከንድ ሰከንዶች ሰው ሰውም ሰውን ሰዎቹ ሰዎቹን ሰዎቹንና ሰዎች ሰዎችም ሰዎችና ሰዎችን ሰዓቱ ሰዓቱን ሰዓታት ሰዓት ሰዓትና ሰዓቶቹ ሰጥተው ሰጥቷል ሰፊ ሲሄዱ ሲሄዱም ሲሆኑ ሲሆን ሲሆንም ሲለወጥም ሲል ሲመለሱም ሲመለስ ሲመርጡ ሲመሳሰሉም ሲመዘገብ ሲመጣ
ሲሠሩ ሲሠሩበት ሲሠራ ሲሰካ ሲሰጠው ሲቀላቀሉ ሲቀመጥ ሲቀረጹ ሲቀረጽ ሲቀርብ ሲቀርጹ ሲቃኙ ሲቆም ሲቋረጥ ሲበራ ሲተዉ ሲታከል ሲታደስ ሲቻል ሲቻልም ሲነበብ ሲነኩ ሲነኩት ሲነገር ሲነጻጸር ሲናገሩት ሲኖረው ሲኖረውና ሲኖሩት ሲኖር ሲኖርዎ ሲከፈት ሲከፋፈል
ሲከፍቱት ሲወሰድ ሲዘጋጅ ሲያልቅ ሲያልቅም ሲያመሳስሉ ሲያስቀምጡት ሲያስተውሉ ሲያስገቡዎት ሲያስገቧቸው ሲያስፈልገው ሲያስፈልግ ሲያቀርቡ ሲያቀርቡም ሲያቆሙ ሲያትሙ ሲያትማቸው ሲያትሟቸው ሲያንሸራትቱ ሲያንቀሳቅሱት ሲያክሉ ሲያወርዱ ሲያገኘው ሲያገኙ ሲያገኝ
ሲያገኟቸው ሲያጋራ ሲያጣ ሲደረግ ሲደርሱ ሲደርስ ሲገመግሙ ሲገቡ ሲገቡም ሲገናኙ ሲገናኝ ሲጋበዙ ሲጋብዙ ሲጋብዟቸው ሲጠናቀቅ ሲጠይቅ ሲጠይቅዎት ሲጠፋ ሲጨርሱ ሲጫወት ሲፈልጉ ሲፈቀድላቸው ሲፈቅድልዎ ሲፈትሹ ሳለ ሳሉ ሳምንቱ ሳምንታት ሳምንት ሳያስቀምጡ
ሳያቆም ሳያነሱ ሳይሆን ሳይለወጡ ሳይለወጥ ሳይለውጡት ሳይለውጥ ሳይላክ ሳይመለሱ ሳይመለስ ሳይመልሱ ሳይቀይሩ ሳይኖር ሳይደረግበት ሳይገናኝ ሳይጠቅስ ሳይጠይቁ ሳይጠይቅ ሳይጨምሩ ሳይጨምር ሳጥናቸውን ሳጥን ሳጥንዎ ሳጥኖቻቸው ስ ስህተት ስለ ስለሆነ ስለሆኑ
ስለለቀቁ ስለሌለው ስለሌሉ ስለሌላቸው ስለመረጡ ስለሚነበብ ስለሚወጣ ስለማይችሉ ስለማይገልጽ ስለሠሩበት ስለሠሩባቸው ስለሠሩት ስለሱ ስለተለወጠው ስለተራራቁ ስለተጠየቁ ስለእያንዳንዱ ስለወጡ ስለዚህ ስለጠፋ ስላለው ስላላለፈ ስላላለፉ ስላላወረደ ስላልሆነ
ስላልተላከ ስላልተዛመደ ስላልተዛመዱ ስላልነበረ ስላገዱ ስላገዷቸው ስልኩ ስልኩን ስልካቸው ስልክ ስልክም ስልክና ስልክን ስልክዎ ስልኮቹ ስልኮቹን ስልኮች ስልኮችን ስልኮችዎ ስሙ ስሙና ስሙን ስሙንና ስማቸው ስማቸውም ስማቸውን ስማቸውንና ስሜን ስሜንና ስም
ስምንት ስምዎ ስምዎን ስምዎንና ስሞቹ ስሞቹን ስሞች ስሞችና ስሞችን ስሪቱ ስሪቱን ስሪታቸው ስሪት ስሪትና ስሪትዎ ስሪትዎን ስሪቶቹ ስሪቶቹን ስሪቶቻቸውን ስሪቶች ስሪቶችና ስሪቶችን ስሪቶችዎን ስራዎን ስር ስርዓተ-ጥለቱን ስርዓተ-ጥለት ስርዓተ-ጥለትዎን
ስቀላ ስብስቡ ስብስቡን ስብስብ ስብስቦች ስንት ስንቶቹ ስካን ስኬት ስኬቶች ስዋሂሊ ስዕሉን ስዕላቸውን ስዕል ስዕልዎን ስዕሎቹ ስዕሎቹን ስዕሎች ስዕሎችና ስዕሎችን ስድስቱ ስድስት ስፋቱም ስፓኒሽ ሸፍኖታል ሽብርተኝነትን ሽፋኑ ሽፋኑን ሽፋን ቀ ቀለሙን ቀለም
ቀለበቱ ቀላል ቀልብሰዋል ቀልብስ ቀረጻ ቀረጻን ቀረጻው ቀረጻውም ቀረጻውን ቀረጻዎ ቀረጻዎቹ ቀረጻዎቹና ቀረጻዎቹን ቀረጻዎቹንም ቀረጻዎቹንና ቀረጻዎቻቸው ቀረጻዎቻቸውም ቀረጻዎቻቸውና ቀረጻዎቻቸውን ቀረጻዎች ቀረጻዎችም ቀረጻዎችና ቀረጻዎችን ቀረጻዎችንም
ቀረጻዎችዎ ቀረጻዎችዎና ቀረጻዎችዎን ቀሪ ቀሪው ቀሪውን ቀርቧል ቀርተዋል ቀርቷል ቀርጸዋል ቀርጸውታል ቀርጿል ቀስ ቀስቱ ቀኑን ቀኑንና ቀናቱ ቀናት ቀን ቀንና ቀኖቹን ቀኖና ቀየሩ ቀዩ ቀዩን ቀይ ቀይር ቀይሮታል ቀይሯቸዋል ቀደመው ቀደም ቀደምት ቀዳሚ
ቀዳሚው ቀድሞ ቀድሞው ቀድሞውኑ ቀድሟል ቀጣዩ ቀጣዩን ቀጣይ ቀጣዮቹ ቀጣዮቹን ቀጥለው ቀጥል ቀጥሎ ቀጥተኛ ቁልፉ ቁልፉና ቁልፉን ቁልፍ ቁልፍዎ ቁልፍዎን ቁራጩ ቁራጩን ቁራጭ ቁራጭን ቁራጮቹን ቁራጮች ቁራጮችን ቁራጮችዎ ቁራጮችዎን ቁጥሩ ቁጥሩን ቁጥር ቁጥርም
ቁጥሮቹ ቁጥሮቹን ቁጥሮቻቸውን ቁጥሮች ቁጥሮችን ቁጥሮችዎ ቃሉ ቃሉን ቃላቱ ቃላቱና ቃላቱን ቃላቱንና ቃላታችን ቃላት ቃላትና ቃላትን ቃላትንና ቃላትዎ ቃላትዎን ቃላቸውን ቃል ቃልም ቃልና ቃልን ቃልዎ ቃልዎም ቃልዎን ቃልዎንም ቃሎቹ ቃሎቻችንን ቃሎች ቅርብ
ቅርጽ ቅርጾች ቅንብሮች ቅንብሮችን ቅንብሮችዎ ቅንጥብ ቅንጥቦች ቅንጥቦችዎ ቅደም ቅዱሱ ቅዱሱን ቅዱሳት ቅዱስ ቅዱስም ቅዱስና ቅዱስን ቅዱስዎ ቅዱስዎን ቅዱሶቹን ቅዱሶቻቸው ቅዱሶቻቸውንና ቅዱሶች ቅዱሶችና ቅዱሶችን ቅዱሶችንና ቅዱሶችዎ ቅዳ ቅድመ ቅድሚያ ቅጂ
ቅጂም ቅጂው ቅጂውን ቅጂዎች ቅጂዎችና ቅጂዎችን ቅጂዎን ቅጂያቸውን ቅጽ ቅጽበት ቆመ ቆመዋል ቆም ቆሞ ቆሟል ቆየ ቆይተዋል ቆይተው ቆይታ ቆይቷል ቋንቋ ቋንቋም ቋንቋና ቋንቋን ቋንቋው ቋንቋውን ቋንቋዎ ቋንቋዎቹ ቋንቋዎቹን ቋንቋዎቹንም ቋንቋዎቹንና
ቋንቋዎቻቸው ቋንቋዎቻችን ቋንቋዎች ቋንቋዎችም ቋንቋዎችና ቋንቋዎችን ቋንቋዎችንና ቋንቋዎችዎ ቋንቋዎን ቋንቋዎንና በ በሁለቱም በሁለት በሁሉም በሂደቱ በሂደት በሃይማኖታቸው በሄዱ በሆነ በሊንኩ በሊንክ በላንግኩዌስት በላዩ በላይ በሌለበት በሌለው በሌላ
በሌላኛው በሌላው በሌሎቹ በሌሎች በሐሳቦች በሕዝብ በሕግ በመለስን በመለወጥ በመላክ በመላው በመልእክቱ በመልእክት በመመሪያ በመመሪያው በመመሪያዎችና በመምረጥ በመምጣት በመሠራት በመሣሪያው በመሥራት በመረጡት በመሰረዝ በመሰብሰብ በመስመሩ በመስመር በመስኩ
በመስክ በመሸጋገር በመቀላቀል በመቀረጽ በመቀበል በመቀየር በመቀጠል በመቅረጫው በመቅረጽ በመተግበሪያ በመተግበሪያው በመታየት በመንገዱ በመንገድ በመካከላቸው በመክፈት በመውጣት በመዝገበ በመዝገቡ በመዝገቡም በመዝገብ በመያዣው በመጀመሪያ በመጀመሪያው
በመጀመር በመግለጫ በመግባት በመግባትዎ በመጠበቅ በመጠባበቅ በመጣ በመጥቀስ በመጨመር በመጨረሻ በመጨረሻው በመጫን በመጫወት በመጻፍ በመጽሐፉ በመጽሐፍ በመጽሐፍና በመፈለግ በመፈተሽ በመፍጠር በሙሉ በሙሉው በሚለወጡት በሚለወጥ በሚለው በሚለውጡት በሚመለከተው
በሚመረጥ በሚመርጡት በሚመርጧቸው በሚመክረው በሚመጡት በሚመጣበት በሚሞሪ በሚሠሩበት በሚሠራበት በሚረዱት በሚሰማበት በሚሰካበት በሚስማማው በሚስጥር በሚሸፍነው በሚቀርጹበት በሚቀርጽበት በሚቀጥለው በሚቀጥሉት በሚቃኙት በሚበቁ በሚችለው በሚዘረጋ በሚያሳየው
በሚያስፈልጋቸው በሚያስፈልግዎት በሚያቆዩት በሚያውቀው በሚያውቅዎት በሚያውቋቸው በሚያገናኙት በሚያገኙት በሚያጋሩ በሚዲያው በሚጀምሩበት በሚጠቀሙበት በሚጠቀም በሚጠቀምበት በሚጠቅሰው በሚጫወተው በሚጽፉት በሚፈትሹት በሚፈጥረው በማህደር በማህደርም በማመሳሰል
በማምጣት በማረጋገጫ በማሳየት በማስላት በማስቀመጥ በማስቀመጥና በማስታወሻው በማስጠንቀቂያ በማሽን በማተም በማንበብ በማንኛውም በማከል በማውረዱ በማውረድ በማዘጋጀት በማዛወር በማየት በማያ በማያቸው በማይደረግበት በማይጠቀምባቸው በማዳመጥ በማጋሪያ በማጋራት
በማግኘት በማጣቀሻ በማጣቀሻውና በማጫወት በምልክቱ በምትኩ በምን በምንባብ በምንባቦች በምንጫቸው በምክንያት በምዕራፉ በምዕራፍ በሠሩ በሠራው በሥራ በሥራዎ በሥዕል በሥዕሎች በሦስት በረቂቅ በረቂቅዎ በሪፖርቶቹ በራሱ በራሳቸው በራስዎ በራሷ በርማኛ በርምኛ
በርሳቸውም በርስ በርተዋል በርቶ በርቷል በርካታ በሰርቨሩ በሰንጠረዥ በሰጠው በሳምንት በስልኩ በስልካቸው በስልክ በስልክዎ በስልኮች በስሙ በስሙና በስማቸው በስም በስሪት በስቀላው በስብሰባው በስብስቡ በስብስብ በስብስቦች በስተቀር በስተቀኝ በቀላሉ በቀላል
በቀረጻ በቀረጻው በቀረጻዎ በቀን በቀጣዩ በቀጥታ በቁልፍ በቁልፎቹ በቁራጩ በቁራጭ በቁራጮቹ በቁራጮች በቁጥሩ በቁጥር በቁጥሮቹ በቁጥሮች በቂ በቃሉ በቃላት በቅርቡ በቅንብሮች በቅደም በቅጽበቶች በቆዩ በቋንቋ በቋንቋቸው በቋንቋው በቋንቋዎ በቋንቋዎች በቡድኑ
በቡድኑም በቡድን በቡድንዎ በቡድኖችዎ በባህሪው በቤተ በብሔራቸው በብዛት በቦታው በተለየ በተለያዩ በተላኩ በተመለሱ በተመረጠው በተመረጡት በተመሳሳይ በተራ በተሳሳተ በተሻለ በተቀመጡበት በተብራሩ በተዘጋጀ በተዘጋጀው በተያዘው በተደረገበት በተጀመረበት
በተገናኙ በተገኘ በተጠቀመበት በተጠበቀ በተጨማሪ በተጨማሪም በታሪካቸው በታሪክ በታች በትንሽ በቻሉ በኋላ በኋላም በነኳቸው በነጠብጣብ በነጥቦቹ በንብርብር በአሃዝ በአምስት በአሞሌው በአሮጌው በአሳሹ በአሳሽ በአሳሽዎ በአቃፊ በአቃፊዎች በአቅራቢያ
በአቅራቢያዎ በአብነቱ በአብነት በአንዱ በአንድ በአንድሮይድ በአንድነት በአንድነትም በአካል በአካባቢዎ በአወቃቀር በአይፎን በአዲሱ በአዲስ በአዲሶቹ በአድራሻዎ በአገልጋዩ በአገር በአጠቃላይ በአጭሩ በአጭር በኢሜይሉ በኢሜይል በኢሜይልዎ በኢንተርኔት
በእርስዎ በእሱ በእነሱ በእነዚህ በእንግሊዝኛ በእያንዳንዱ በእያንዳንዱም በእያንዳንዳቸው በእጅ በከፈቱት በኩል በካልኩሌተሩ በካሜራው በካርታና በካርታው በካርታውና በካርዱ በካርድ በክብ በክፍሉ በክፍል በክፍሎቹ በክፍሎቻቸው በክፍሎች በኮምፒውተር
በኮምፒውተርዎ በኮዱ በወረፋ በውርዶች በውስጡ በውስጣቸው በውስጣቸውም በውይይት በውይይቶች በዕቅዱ በዙ በዚሁ በዚህ በዚህኛው በዚያ በዚያች በዚያው በዜግነታቸው በዝርዝሩ በዝርዝር በዝርዝርዎ በየ በየሁለት በየሳምንቱ በየቀኑ በየቋንቋው በየትኛው በየትኛውም
በየትኞቹ በየክፍሉ በየወሩ በየጥቂት በይለፍ በይዘት በደህና በደመናው በደማቅ በደረሰበት በደረጃ በደረጃውም በደንብ በደወሉ በድምሩ በድምፁ በድምፃቸው በድምፅ በድምፅም በድረ በድረ-ገጽ በድር በድርጅቱ በድርጅት በድርጅትዎ በድጋሚ በጅማሬ በገምጋሚዎች በገጹ
በገጾቻቸው በገፋ በጊዜ በጊዜው በግምገማ በግምገማው በግምገማዎ በግምገማዎች በግቡ በግብዣ በግብዣቸው በግብዣው በግብዣዎ በግንኙነት በግዴታ በጠቅላላው በጠቆረ በጣም በጥቂት በጥቅም በጥቅስ በጥቅሶቹ በጥቅሶቻቸው በጥቅሶች በጥናቱ በጥናቱና በጥናት በጥያቄዎች
በጥጉ በጭራሽ በጻፉት በጽሑፉ በጽሑፍ በፆታቸው በፆታዊ በፊት በፊትም በፋይሉ በፋይልዎ በፋይሎች በፋይሎችዎ በፍላሹ በፍላሽ በፍተሻዎቹ በፍጥነት ቡድኑ ቡድኑም ቡድኑን ቡድን ቡድንም ቡድንን ቡድንዎ ቡድንዎን ቡድኖቻችን ቡድኖች ቡድኖችም ቡድኖችን ቡድኖችዎ
ቡድኖችዎም ቢሆን ቢሆንም ቢሉ ቢሠራው ቢሰረቅ ቢበላሽ ቢበዛ ቢኖር ቢወሰድ ቢዘገይ ቢዘጉትም ቢያንስ ቢደረግ ቢጠፋ ቢጫ-ብርቱካናማ ቢጫነት ባህል ባለ ባለበት ባለቤቱ ባለቤቱን ባለቤት ባለው ባለፈ ባለፈው ባለፉት ባሉ ባሉበት ባሉት ባሉዎት ባልሆነ
ባልመረጧቸው ባልበሩበት ባሕሪ ባሕሪያቸው ባቀረቡ ባቆዩዋቸው ባበራበት ባተሙት ባትሪ ባትሪው ባንዲራ ባንዲራው ባከለው ባይኖርም ባዶ ባጋራቸው ቤተ ቤተሰብ ቤንጋሊ ቤንጋሊኛ ብ ብለዋል ብለው ብሉይ ብሎ ብሏል ብቸኛው ብቻ ብቻውን ብዙ ብዙም ብዙውን ብዙዎችን
ብዛታቸውን ብዛት ቦታ ቦታና ቦታን ቦታው ቦታውን ቦታዎ ቦታዎች ቪዲዮ ቪዲዮውን ቪዲዮዎቹ ቪዲዮዎች ተለወጠ ተለውጠዋል ተለውጧል ተለይተው ተለይቶ ተለይቷል ተልከዋል ተልኳል ተመለሱ ተመላሽ ተመልሰዋል ተመልሰው ተመልሷል ተመልካች ተመልካቾች ተመልክቷል
ተመርጠዋል ተመርጧል ተመሳሳይ ተመሳሳዮቹ ተመክሮ ተመክሯል ተመዝግቦ ተመዝግቧል ተሞልቷል ተሞክሯል ተሠርተው ተሠርቶ ተሠርቷል ተረድተውታል ተረድቼዋለሁ ተረጋግጧል ተራ ተራዎ ተርጓሚ ተርጓሚው ተርጓሚውም ተርጓሚዎቹን ተርጓሚዎቻቸውን ተርጓሚዎች ተርጓሚዎችም
ተርጓሚዎችና ተርጓሚዎችን ተርጓሚዎችዎ ተርጓሚዎችዎን ተሰርቋል ተሰርዟል ተሰክቷል ተሰጥቷል ተሳስረዋል ተሳክተዋል ተሸፍነዋል ተሸፍኗል ተሻሽሎ ተሻሽሏል ተቀላቅለዋል ተቀላቅሏል ተቀልብሷል ተቀምጠዋል ተቀምጧል ተቀራርበው ተቀርጸዋል ተቀርጿል ተቀበል ተቀባይነት
ተቀብለዋል ተቀብሎታል ተቀይረዋል ተቀይሯል ተቀድቷል ተቃርበዋል ተቆልፏል ተቆጥረዋል ተቆጥሯል ተቋርጧል ተበላሸ ተበላሽተው ተበላሽቷል ተበትኗል ተብለው ተብሎ ተብሎም ተብራርቷል ተተርጉመዋል ተተክተዋል ተተግብሯል ተትተዋል ተትቷል ተነቧል ተነግረዋል ተነግሮ
ተነግሯል ተናገሩ ተናጋሪዎቹ ተናግረዋል ተናግረው ተንቀሳቅሷል ተከልክሏል ተከተሉን ተከተላቸውን ተከተል ተከታዮች ተከትሎ ተከናውነዋል ተከናውኗል ተከፋፍሏል ተከፍቶ ተካትቷል ተወስዷል ተወያዩ ተወግደዋል ተወግዷል ተዋህዷል ተዘሏል ተዘጋጅተዋል ተዘጋጅቶለታል
ተዘጋጅቶላቸዋል ተዘግቷል ተዛማጅ ተዛውሯል ተያይዘዋል ተያይዟል ተይዟል ተደርድሮ ተደርድሯል ተደርገዋል ተደርገው ተደርጎበታል ተደርጎባቸዋል ተደርጓል ተደብቋል ተጀምሯል ተገምግሟል ተገናኝተው ተገናኝቶ ተገናኝቷል ተገኝተዋል ተገኝቷል ተጋርተዋል ተጋርቷል
ተጋብዘዋል ተጠቅመውበታል ተጠቅሞበታል ተጠቅሞበት ተጠቅሟል ተጠብቀው ተጠናቀዋል ተጠናቋል ተጠይቀዋል ተጠይቋል ተጣብቀው ተጨማሪ ተጨምረዋል ተጨምሯል ተጫወተ ተጭነው ተጭኖ ተጭኖበት ተጽዕኖ ተጽፎ ተፈቅዷል ተፈትሿል ተፈጥሯል ተፈጥሯዊ ተፈጥሯዊና ቱን ታሪኩ
ታሪክ ታሪክና ታሪኮች ታሪኮችን ታትመዋል ታትሟል ታች ታችኛው ታክሏል ታይኛ ታድሷል ታጋሎግኛ ታግደዋል ታግዷል ታጠናለች ትልቅ ትምህርት ትምህርቶች ትምህርቶችና ትር ትርጉሙ ትርጉሙም ትርጉሙና ትርጉሙን ትርጉማቸው ትርጉማቸውን ትርጉም ትርጉምዎ ትርጉሞቹ
ትርጉሞች ትርጉሞችን ትስስሩ ትስስሩን ትስስር ትስስሮቹ ትስስሮቹን ትስስሮች ትስስሮችን ትቀርጻለች ትተዋቸዋል ትተው ትተውታል ትቶ ትቷል ትናንሽ ትናንት ትንሽ ትንንሾቹ ትኩረት ትክክለኛ ትክክለኛነቱንና ትክክለኛና ትክክለኛው ትክክለኛውን ትክክል ትፈልገዋለች
ቶከኑ ቶከኑን ቶከን ቶከኖች ቻርጀር ቻርጅ ቻናሉ ቻይንኛ ችላ ችግሩ ችግር ችግሮች ኃላፊነት ኃጢአት ኋለኛ ኋለኞቹ ኋላ ነበሩ ነበር ነክተው ነው ነዎት ነገ ነገር ነገርን ነገሮች ነገሮችም ነገሮችን ነጠብጣብ ነጥቡ ነጥብ ነጥቦቹ ነጥቦቹን ነጥቦች ነጥቦችን
ነጻ ነፃ ናሙናዎች ናቸው ኔፓሊ ኔፓሊኛ ን ንም ንቁ ንብረት ንዑስ ንድፍ ንጥል ንጥልና ንጥሎች ንጥሎችን ኛው አ አሁኑኑ አሁን አሁንም አሃዙ አሃዝ አሃዞቹ አሃዞች አሃዞችን አለ አለመሆኑን አለመሆንዎን አለበት አለባቸው አለብዎት አለኝ አለው አለዎት አሉ
አሉት አላለቀም አላለፈም አላረጋገጠም አላስገባዎትም አላቸው አላውቀውም አላውቅም አላደረገበትም አላገኘም አላገኘንም አላጫወቱትም አልላከም አልመለሰም አልሠራም አልሰጠም አልቀረበም አልቀረቡም አልቀረጸም አልቀረጸውም አልቆበታል አልቋል አልበሩም አልተለወጠም
አልተላከም አልተላኩም አልተመለሰም አልተመረጠም አልተሞላም አልተሟላም አልተሠራም አልተሰረዘም አልተሰረዙም አልተሰካም አልተሰጠም አልተሰጠውም አልተሳካም አልተቀለበሰም አልተቀመጠም አልተቀረጸም አልተቀረጹም አልተቀበለም አልተቀበለውም አልተቀበለዎትም
አልተቀየረም አልተተረጎመም አልተተገበረም አልተቻለም አልተናገረም አልተንቀሳቀሰም አልተከናወነም አልተከፈተም አልተከፈቱም አልተከፋፈለም አልተካተተም አልተካተቱም አልተወገደም አልተዋቀረም አልተዘጋጀም አልተዛመዱም አልተደረገም አልተደረገበትም አልተጀመረም
አልተገለጸም አልተገናኘም አልተገኘም አልተጋራም አልተጠቀመበትም አልተጠቀሙበትም አልተጠናቀቀም አልተጠየቀም አልተጨመረም አልተጫነም አልተጫኑም አልተጻፈም አልተፈቀደላቸውም አልተፈቀደልዎትም አልተፈቀደም አልታተመም አልታተሙም አልታከለም አልታወቀም አልታደሰም
አልታገደም አልቻለም አልቻሉም አልቻልንም አልነበረም አልነበረውም አልከፈቱትም አልዋለም አልያዘም አልደረሰም አልደረሱም አልጀመረም አልገቡም አልጠፋም አልጨመረም አልጨረሰም አልፈቀደም አልፈተሸውም አልፈዋል አልፎበት አልፏል አሏቸው አመሰግናለሁ አመጣዎት
አማራጭ አማራጮቹን አማራጮች አማርኛ አማካሪ አማካሪው አማካሪዎች አማካኝነት አምስት አምስትን አምድ አሞሌ አሞሌው አሞሌዎቹ አሥራ አሥር አረንጓዴ አረንጓዴው አረንጓዴዎቹ አረጋግጠው አረጋግጧል አረፋ አረፋው አራቱ አራት አርቀው አርታዒው አርታዒውን አርዕስቱ
አርዕስቶች አሮጌ አሰጣጥ አሳሹ አሳሹም አሳሽ አሳታሚው አሳውቀናል አሳይ አስቀምጠናል አስቀምጠው አስቀምጥ አስቀምጦ አስቀድመን አስቀድመው አስቀድሞ አስተማማኝ አስተባባሪ አስተዋሉ አስተያየቱ አስተያየቱን አስተያየት አስተያየትዎ አስተያየትዎን አስተያየቶች
አስተያየቶችና አስተያየቶችን አስተዳዳሪ አስተዳዳሪን አስተዳዳሪው አስተዳዳሪዎች አስተዳዳሪዎችና አስቸኳይ አስወግደዋል አስወግዱኝ አስወግድ አስገባው አስገብተው አስገብተውዎታል አስገብቷል አስፈላጊ አሻሽለው አሻሽለውታል አሻሽሏል አቀራርበው አቁመዋል አቁመው
አቁሟል አቃፊ አቃፊው አቃፊዎቹ አቃፊዎቹን አቃፊዎቹንና አቃፊዎች አቃፊዎችና አቃፊዎችን አቅጣጫ አቆይተዋል አቆይተው አቆይተውታል አቆጣጠሩ አቆጣጠሩን አቆጣጠር አቆጣጠሮቹን አቆጣጠሮች አቆጣጠሮችን አቋርጦታል አባሉን አባላቱ አባላት አባላትን አባላትዎ አባል
አባባል አቤቱ አብረዋቸው አብረው አብራችሁ አብሮ አብሮት አብቅቷል አብነቱ አብነቱን አብነታቸውን አብነት አብነትና አብነቶች አብነቶችን አብነቶችንና አብዛኛው አብዛኞቹ አትመዋል አቻ አነጋገሩ አነጋገር አናት አናውቅም አንቀጽ አንባቢዎች አንብበው አንብቦ
አንችልም አንደኛ አንዱ አንዱም አንዱን አንዳቸውም አንዳቸውንም አንዳንድ አንዳንዶቹ አንዳንዶቹን አንዴ አንድ አንድን አንጻር አከናውነዋል አካል አካባቢ አክሏቸዋል አወቃቀሩ አወቃቀር አውርዶ አውታረ አዎ አዝራሩ አዝራሩን አዝራር አዝራርም አዝራሮቹ አያሳዩም
አያሳይም አያስቀምጥም አያስገባዎትም አያስፈልገውም አያስፈልጋቸውም አያስፈልግም አያስፈልግዎትም አያቀርብም አያበቃም አያትሙ አያካትቱትም አያካትቷቸውም አያውቀውም አያውቅም አያየውም አያይም አያደርግም አያገኙም አያገኝም አያገኟቸውም አያጋሩ አያጋሩም
አያጠናቅቁም አይ አይሄዱም አይሄድም አይሆንም አይለወጥም አይላኩም አይላኩት አይላክም አይልክላቸውም አይልክም አይመለስም አይመሳሰሉም አይመከርም አይመዘግብም አይመጡም አይምረጡ አይሠራም አይሰማም አይሰረዙም አይሰረዝም አይሸፍንም አይሽጡት አይቀላቀልም
አይቀመጡም አይቀመጥም አይቀበለውም አይቀየሩም አይቀየርም አይቀይርም አይቀዳም አይቀጥልም አይቅረብ አይቅረጹ አይቆጠሩም አይቆጠርም አይቆጥሩም አይበቃም አይተው አይታተምም አይታወቅም አይታይም አይቻልም አይችሉም አይችልም አይነኩም አይነገራቸውም አይናገሩም
አይናገርም አይኖርም አይከፍትም አይካተቱም አይክፈቱ አይወርድም አይወስድም አይወገድም አይውልም አይደለሁም አይደለም አይደሉም አይደምቁም አይደርስም አይደርስበትም አይገመገምም አይገባም አይጠቀሙ አይጠቅምም አይጠብቅም አይጠናቀቅም አይጠየቁም አይጠየቅም
አይጠይቁ አይጠይቅም አይጠፋም አይጨመርም አይጫኑበት አይጫኑት አይጫወትም አይጻፉ አይፈልጉም አይፈቀድላቸውም አይፈቀድም አይፈቅድም አይፈጠርም አደጋ አዲሱ አዲሱን አዲሱንም አዲስ አዲሶቹ አዲሶቹን አዳመጡ አዳማጩ አዳምጠው አዳምጣ አዳምጦ አዳዲስ አድማጭ
አድማጮች አድራሻ አድራሻቸው አድራሻው አድራሻውን አድራሻውንና አድራሻዎን አድርገዋል አድርገው አድርግ አድርጎ አድርጎት አድርጓል አድርጓቸው አዶ አጀማመር አገልጋዩ አገልጋዩን አገልጋይ አገልግሎቱን አገልግሎት አገልግሎቶችን አገሩን አገር አገሮች አገናኙ
አገናኝ አገኘነው አገኘው አጋር አጋርም አጋርን አጋርዎ አጋርዎን አጋሮች አጋሮችን አጋሮችዎ አጋሮችዎን አግኝተናል አግኝተዋል አግኝቷል አግደዋል አጠቃላይ አጠቃቀም አጠቃቀምና አጠገቡ አጠገብ አጠገብዎ አጥቷል አጥፍተው አጥፍቶታል አጥፍቷል አጭር አጽድቀዋል
አፈስሳለሁ ኢሜይሉ ኢሜይሉን ኢሜይሌን ኢሜይል ኢሜይልም ኢሜይልና ኢሜይልዎ ኢሜይልዎም ኢሜይልዎና ኢሜይልዎን ኢሜይሎችን ኢንተርኔት ኢንዶኔዥያኛ እመርጣለሁ እምቢ እሠራዋለሁ እረኛ እረኛዬ እራስዎ እርምጃ እርሱን እርስ እርስዎ እርስዎም እርስዎን እርስዎንና
እርቃን እርዳታ እርግጠኛ እሱ እሱም እሱን እሱንም እሳት እሴቶቹ እሴቶች እስከ እስከሚወጡ እስከሚያውቀው እስከዚያ እስከዚያው እስከጠቀሰ እስኪሆን እስኪላኩ እስኪላክ እስኪመልስ እስኪመርጡ እስኪቀበለው እስኪቀበሉት እስኪከናወን እስኪከፋፈሉ እስኪከፋፈል
እስኪከፋፍለው እስኪከፍታቸው እስኪያልቅ እስኪያስቀምጡ እስኪያበሩት እስኪያትሙት እስኪያዘምኑ እስኪያዩ እስኪያገኝ እስኪያጋሩት እስኪደርስ እስኪገኝ እስኪጠናቀቅ እስኪጠይቁ እስኪጠይቅ እስኪጠፋ እስኪጨርሱም እስኪጨርስ እስኪጫን እስኪጸድቅም እስካሁን እስካለ
እስካሉ እሺ እቀበላለሁ እባክህ እባክዎ እትም እቶን እነሆ እነርሱ እነሱ እነሱም እነሱን እነዚህ እነዚህን እነዚህንም እነዚያ እነዚያኑ እነዚያን እና እናመሰግናለን እናመጣለን እናሳውቃለን እናሳይዎታለን እናክላለን እናያለን እናጠፋለን እኔ እንልካለን
እንልክልዎታለን እንመልሳለን እንሰጥዎታለን እንቅስቃሴ እንነግርዎታለን እንኳን እንወስዳለን እንደ እንደሆነ እንደሆነና እንደሆኑ እንደሆኑና እንደላከ እንደላከው እንደላካቸው እንደመጣ እንደሚሄዱ እንደሚሆኑ እንደሚሆን እንደሚለው እንደሚለውና እንደሚሉት
እንደሚላክ እንደሚል እንደሚልና እንደሚመለከት እንደሚመልሱ እንደሚመጡ እንደሚመጣ እንደሚሠራ እንደሚሠራበት እንደሚሠራውና እንደሚረዳቸው እንደሚሰረዝና እንደሚሰሩ እንደሚሰራ እንደሚስማማ እንደሚሸፍን እንደሚቀላቀሉ እንደሚቀርብ እንደሚቀበሉ እንደሚቀበሉትም
እንደሚቀበል እንደሚቀይረው እንደሚቆጠሩ እንደሚቆጠሩት እንደሚባል እንደሚተረጎም እንደሚታዩ እንደሚታይ እንደሚታይም እንደሚቻል እንደሚችሉ እንደሚችሉና እንደሚችል እንደሚከተል እንደሚከፋፈሉ እንደሚከፋፈል እንደሚከፋፍል እንደሚዘረዝራቸው እንደሚዛመዱ
እንደሚዛመድ እንደሚያሳዩት እንደሚያሳይ እንደሚያስቀምጡት እንደሚያስቀምጥ እንደሚያስቀር እንደሚያስወግድና እንደሚያስፈልግዎት እንደሚያቆዩ እንደሚያብራራው እንደሚያከናውነው እንደሚያዝ እንደሚያየው እንደሚያዩ እንደሚያዩት እንደሚያደርገው እንደሚያደርጉ
እንደሚያደርጉት እንደሚያደርግ እንደሚያዳምጡ እንደሚያዳምጥ እንደሚያገኝ እንደሚያገኝና እንደሚያጋራው እንደሚደረግ እንደሚጀምሩ እንደሚጀምር እንደሚገቡ እንደሚገናኙ እንደሚገኝ እንደሚጋራ እንደሚጋብዙ እንደሚጠራቸው እንደሚጠቀሙበት እንደሚጠቀሙበትና እንደሚጠቀም
እንደሚጠቁሙ እንደሚጠብቁ እንደሚጠብቅ እንደሚጠይቁ እንደሚጽፈው እንደሚፈልጉ እንደሚፈልግ እንደሚፈቅድ እንደሚፈቅድላቸው እንደሚፈተሹ እንደሚፈተሽ እንደሚፈትሽ እንደሞከረ እንደሠራ እንደሠራው እንደራስዎ እንደሰጠ እንደቀረበ እንደቀረጸው እንደቀደሙ እንደቃኙ
እንደቆሙ እንደበራ እንደተለመደው እንደተለወጠ እንደተለወጠና እንደተላከ እንደተመረጠ እንደተመከረ እንደተመከሩም እንደተሳሰሩ እንደተቀመጠ እንደተቀረጸ እንደተቀረጸና እንደተቀረጹ እንደተቀረጹና እንደተቀየሩ እንደተቆጠሩ እንደተተረጎመ እንደተተዉ እንደተነገረው
እንደተናገረው እንደተከናወነ እንደተከናወኑ እንደተከፈቱም እንደተከፋፈለው እንደተከፋፈሉት እንደተወገደ እንደተደረገ እንደተደረገና እንደተደራጀ እንደተገናኙ እንደተገኘ እንደተጠናቀቁ እንደተጠየቀ እንደተጨመረ እንደተጫወተ እንደተጫወተና እንደተጻፈ እንደተጻፈው
እንደነበረ እንደነበሩ እንደዘገዩ እንደዚህ እንደያዘና እንደደረሰ እንደደረሱ እንደጀመሩ እንደገመገመው እንደገቡ እንደገና እንደገናም እንደጋበዘዎ እንደጻፈ እንደጻፈው እንደጻፉ እንደጻፉት እንደፈለጉ እንዲሁ እንዲሁም እንዲህ እንዲሆኑ እንዲሆን እንዲላክ
እንዲመልሱት እንዲመርጡ እንዲመርጥ እንዲመስል እንዲሠሩ እንዲሠሩበት እንዲሠሩባቸው እንዲሠራ እንዲሠራው እንዲረዳ እንዲረዳው እንዲረዳዎት እንዲሰሙ እንዲሰሙትና እንዲሰማ እንዲሰማው እንዲሰጠውም እንዲሰጥዎ እንዲስማሙ እንዲስማማ እንዲሸፍን እንዲቀላቀሉ
እንዲቀላቀል እንዲቀረጽ እንዲቀርጸው እንዲቀርጹ እንዲቀርጻቸው እንዲቀርጽ እንዲቀጥል እንዲቀጥልም እንዲቃኙ እንዲቃኙት እንዲቆዩ እንዲበራ እንዲተላለፉ እንዲተርከው እንዲተይቡበት እንዲታይ እንዲችሉ እንዲነኩ እንዲነካ እንዲናገሩት እንዲኖረው እንዲከተሉ
እንዲከተሉት እንዲከፍቱ እንዲከፍቱት እንዲያልፍ እንዲያረጋግጡ እንዲያሳዩዎት እንዲያሳይዎት እንዲያስተሳስር እንዲያስተዳድሩ እንዲያስተዳድር እንዲያስወግድ እንዲያስጀምረው እንዲያስገቡት እንዲያስገቡዎት እንዲያስገባዎት እንዲያስገባዎትም እንዲያስገቧቸው
እንዲያቀርቡት እንዲያበሩ እንዲያወርዱ እንዲያውቁ እንዲያውቅ እንዲያየው እንዲያዩ እንዲያዩት እንዲያደራጁ እንዲያደርሱ እንዲያደርጉ እንዲያደርጉት እንዲያደርግ እንዲያዳምጡ እንዲያዳምጥ እንዲያገናኝ እንዲያገኘው እንዲያገኙ እንዲያገኙት እንዲያገኙትና
እንዲያገኛቸው እንዲያገኝ እንዲያገኝና እንዲያጋሩት እንዲያግዙ እንዲያግዝዎት እንዲደረግ እንዲገመግሙና እንዲገመግም እንዲገቡ እንዲገባ እንዲገናኝ እንዲጋብዝ እንዲጠቀሙ እንዲጠቀሙበት እንዲጠቀም እንዲጨመር እንዲጨምረው እንዲጨምሩ እንዲፈቅዱ እንዲፈተሽም
እንዲፈትሹ እንዲፈትሽ እንዳለ እንዳለቀ እንዳለበት እንዳለብዎ እንዳለብዎት እንዳለና እንዳለው እንዳለውና እንዳለዎት እንዳለፉና እንዳሉ እንዳሉት እንዳላቸው እንዳልሆነ እንዳልመለሱ እንዳልሠራ እንዳልተከናወነ እንዳረጋገጠ እንዳቀደ እንዳቀደና እንዳያስፈልግ
እንዳያጸዳ እንዳይሆን እንዳይሠሩ እንዳይቀሩ እንዳይዘጋብዎት እንዳይጭን እንዳደረገ እንዳደረገው እንዳዳመጠ እንዳዳመጡ እንዳዳመጡና እንዳገኘና እንዴት እንድናመጣው እንድንሠራ እንጂ እንግሊዝኛ እንጽፋለን እንፈልጋለን እኛ እኩል እውቅና እውነተኛ እውነተኛው
እዚሁ እዚሁም እዚህ እዚህም እዚያ እዚያው እየሄደ እየሆነ እየላኩ እየመጡ እየሠሩ እየሠራ እየሠራበት እየሰሩ እየሰጠ እየቀረጸ እየቀየሩት እየቆየ እየቆጠረ እየተላኩ እየተመሳሰለ እየተሰላ እየተቀላቀለ እየተቀመጠ እየተቀበለ እየተከተሉ እየተካሄደ እየተዘጋጁ
እየተዛወሩ እየተጫነ እየተጫኑ እየተፈጠረ እየታሰበበት እየታከለ እየከፈተ እየከፈተው እየወረደ እየወረዱ እየወሰደ እየደመቀ እየገመገሙ እየጋበዙ እየጠበቀ እየጠበቁ እየጠየቀ እየፈለገ እያለ እያለዎት እያሉ እያመሳሰሉ እያመጣው እያንዳንዱ እያንዳንዱም
እያንዳንዱን እያንዳንዱንም እያንዳንዳቸው እያንዳንዳቸውን እያከሉ እያዘመነ እያዘጋጀ እያየ እያደረገ እያደጉ እያገዘዎት እያጋራ እይታ እይታው እይታውንም እድገቱ እድገቱን እድገታቸውን እድገት እድገትን እገዛ እገዛን እገዳ እገዳውን እገዳዎችዎና እግዚአብሔር
ከ ከሁለት ከሁሉም ከሆነ ከሆነባቸው ከሆነው ከሆኑ ከሆኑት ከለውጦችዎ ከሊንኩ ከሊንክ ከላከልዎ ከላከው ከላኩልዎት ከላዩ ከላይ ከሌለ ከሌለው ከሌላ ከሌላኛው ከሌላው ከሌሎቹ ከሌሎች ከመሆንዎ ከመለያው ከመላኩ ከመልስዎ ከመልሶቹና ከመልሶቻቸው ከመልእክት
ከመመሪያው ከመሣሪያ ከመሣሪያዎች ከመረጡም ከመረጡት ከመሰረዙ ከመስመር ከመቀላቀሉ ከመቀላቀልዎ ከመቅረጹ ከመቅረጻቸው ከመቅረጽ ከመቅረጽዎ ከመቅዳትዎ ከመተግበሪያው ከመነሻው ከመናገር ከመናገርዎ ከመወሰንዎ ከመውጣት ከመዝገቡ ከመደብሩ ከመድረሱ ከመጀመሪያው
ከመጀመራቸው ከመግባታቸው ከመጓዝዎ ከመጠቀምዎ ከመጠን ከመጡበት ከመጣ ከመጣበት ከመጨረሱ ከመጨረሻው ከመጽሐፍ ከመጽደቁ ከሚለው ከሚለዩባቸው ከሚልኩት ከሚመልሷቸው ከሚመርጧቸው ከሚሠሩባቸው ከሚቀርጹት ከሚችሉት ከሚወስደው ከሚያልፉባቸው ከሚያሳየው
ከሚያስፈልጓቸው ከሚያካትቷቸው ከሚያክሉት ከሚያደርጉ ከሚያጋራው ከሚያግዝዎት ከሚደብቁት ከሚገልጸው ከሚጠቀምባቸው ከሚጠብቁት ከማለቃቸው ከማረጋገጫ ከማሳየት ከማስቀመጥዎ ከማስታወሻዎቹ ከማስታወሻዎች ከማስወገዱ ከማስገባቱ ከማስገባትዎ ከማቅረብዎ ከማቆየትዎ
ከማተምዎ ከማከልዎ ከማያ ከማጋራትዎ ከማጣሪያው ከማጣቀሻ ከምርጫዎቹ ከምትኬ ከምንባብ ከምንጩ ከምክንያታቸው ከምክንያት ከምክንያትዎ ከሠራም ከሠራው ከሠሯቸው ከሥሩ ከሥራው ከሥራዎ ከረቂቁ ከረቂቅዎ ከራሱ ከራሳቸው ከራስዎ ከርዕሱ ከርዕሶቻቸው ከሰሙት
ከሰንጠረዡ ከሰዎቹ ከሰዎቻቸው ከሱ ከሲም ከስልኩ ከስልኩም ከስልካቸው ከስልኮቼ ከስሙ ከስምዎ ከስሪቱ ከስሪት ከስሪቶቹና ከስብስቡ ከስዕል ከስዕሎቹ ከስዕሎቻቸውና ከስድስት ከቀረበ ከቀረጻ ከቀረጻው ከቀረጻዎ ከቀረጻዎቹና ከቀረጻዎቻቸው ከቀረጻዎቻቸውና ከቀኝ
ከቀየሩ ከቀደመ ከቀደመው ከቀጠለ ከቀጣይ ከቀጣዮቹ ከቁልፍ ከቁራጭ ከቁራጮቹ ከቁጥር ከቁጥሮቹ ከቃሉ ከቃላት ከቃላትዎ ከቅርብ ከቅድመ ከቆመ ከቋንቋው ከቋንቋዎ ከቋንቋዎቹ ከቋንቋዎች ከቋንቋዎችዎ ከበፊቱ ከቡድኑ ከቡድን ከቡድንዎ ከቡድኖችዎ ከባልደረባ ከባድ
ከቤተ ከተለያዩ ከተላከ ከተላኩ ከተመላሽ ከተመረጡት ከተሠራበት ከተረዱት ከተሰረዘ ከተሰጠ ከተቀረጸ ከተቀረጹ ከተቀበሉት ከተቀየረ ከተቃኘ ከተቋረጠ ከተናገሩ ከተናገሩት ከተከናወነ ከተዉት ከተዘጋጀ ከተደገመ ከተገናኘ ከተጫነ ከተጫኑ ከታሪክ ከታተሙበት ከታች
ከታከለ ከታየ ከትልቅ ከትርጉሙና ከትርጉማቸውና ከትንሽ ከነበረ ከነበረው ከነበሩበት ከነበሩት ከነኩ ከነገ ከአሁን ከአምስት ከአሥር ከአሮጌው ከአስተያየት ከአስተዳዳሪ ከአሻራቸው ከአሻራው ከአቆጣጠራቸው ከአብነት ከአንቀጹ ከአንድ ከአውታረ ከአዲሱ ከአገልጋዩ
ከኢሜይሉ ከኢንተርኔት ከእርሳቸው ከእርስዎ ከእሱ ከእነርሱ ከእነሱ ከእነዚሁ ከእነዚህ ከእንግዲህ ከእያንዳንዱ ከከበዱ ከካርታ ከካርታው ከክፍሉ ከክፍል ከክፍሎቹ ከኮምፒውተርዎ ከኮዱ ከወረደ ከወትሮው ከውጭ ከዓመቱ ከዕቅዱ ከዘጉ ከዙሪያው ከዚህ ከዚያ ከዚያም
ከዚያው ከዝርዝሩ ከዝርዝር ከዝርዝሮቹ ከየት ከየትኛው ከያዘ ከያዛቸው ከይዘታችን ከይዘት ከይዘትዎ ከደረሰ ከድምፁ ከድምፃቸው ከድምፅ ከድርጅቱ ከድርጅታቸው ከድርጅትዎ ከድሮው ከጀመሩ ከጀመሩበት ከጀመሩት ከጅምሩ ከገቡ ከገጹ ከጋራ ከጋበዘዎት ከግማሽ
ከግምገማ ከግምገማው ከግምገማዎ ከግምገማዎቹ ከግቡ ከግባቸው ከግዴታ ከጎኑ ከጎናቸው ከጠቀሰና ከጠበቀ ከጠየቀ ከጠየቀው ከጠፉ ከጠፋ ከጥቂት ከጥናቱ ከጥያቄዎ ከጻፉ ከጽሑፉ ከጽሑፍና ከጽሑፍዎ ከፈለጉ ከፊል ከፊትዎ ከፋይሎችዎ ከፍተሻዎቹ ከፍተሻዎቻቸው ከፍተው
ከፍቶ ኩዌስቶች ኪ ኪዳን ካለ ካለም ካለበት ካለብዎት ካለው ካለዎት ካለፈ ካለፈው ካሉ ካሉት ካላለቀ ካላቸው ካላወቋቸው ካላዩ ካላገኘው ካልሆነ ካልመከረው ካልቃኙት ካልተመረጠ ካልተሳካ ካልተስማሙ ካልተከፈተ ካልተደረገ ካልታየ ካልቻሉ ካልነኩ ካልኩሌተሩን
ካልኩሌተር ካልወሰደው ካልጀመረ ካልጠበቁ ካልጠየቀዎት ካልጠየቁ ካሏቸው ካመሳሰለ ካሜራ ካሜራውን ካሪስ ካርታ ካርታቸውን ካርታና ካርታው ካርታውና ካርታውን ካርታውንና ካርታዎች ካርታዎችና ካርታዎችን ካርታዎችንና ካርዱ ካርዱን ካርድ ካርዶችን ካሰቡ ካሳየ
ካስቀመጡበት ካስቀመጡት ካስፈለገ ካስፈለገም ካስፈለገው ካቀረቧቸውም ካቆመበት ካቆሙበት ካበቃ ካተሙ ካወቁት ካዩ ካደረገ ካገኘ ካጋራ ክልል ክርስቲያን ክቡ ክብ ክትትልም ክፈት ክፉ ክፍለ ክፍሉ ክፍሉን ክፍል ክፍልና ክፍልን ክፍልዎ ክፍሎቹ ክፍሎቹን
ክፍሎቹንና ክፍሎቻቸው ክፍሎች ክፍሎችም ክፍሎችና ክፍሎችን ክፍሎችዎ ክፍተት ክፍት ክፍፍሉ ኮምፒውተር ኮከብ ኮዱ ኮዱና ኮዱን ኮዳቸውም ኮዳቸውን ኮድ ኮድም ኮድዎ ኮድዎን ኮዶቻቸው ኮዶች ኮዶችና ኮዶችን ወረዳ ወሩ ወራት ወር ወርቃማ ወርዷል ወሰደ ወሲባዊ
ወቅታዊ ወቅት ወን ወንዙ ወንጌላት ወንጌላትና ወኪል ወይም ወይንም ወደ ወደላከው ወደሌለበት ወደሚለው ወደሚሸፍነው ወደሚቀላቀሉባቸው ወደሚችሉበት ወደሚያሳየው ወደሚያስፈልጋቸው ወደሚያነባቸው ወደሚያዳምጠው ወደሚጀምርበት ወደራስዎ ወደተቀመጡባቸው ወደተገኙት
ወደተፈለገው ወደኋላ ወደኋላና ወደነበረበት ወደነበሩበት ወደዚህ ወደዚህም ወደዚያ ወደፊት ወዲህ ወዲያውኑ ወዳለባቸው ወዳለው ወዳጅ ወገን ወጥ ወጥተዋል ወጥቷል ዋና ዋናው ውሉን ውል ውሎ ውሎች ውሎችና ውሎችን ውሎችንና ውሏል ውርዶች ውስጡ ውስጥ ውይይት
ውይይቶች ውድቅ ውጤቱ ውጤት ውጭ ውጭም ዓላማ ዓላማና ዓመት ዓመፅ ዓመፅን ዓምድ ዓምዶቹን ዓምዶች ዓረብኛ ዓረፍተ ዓይነቱን ዓይነታቸው ዓይነት ዓይነቶቹ ዓይነቶች ዕቅዱ ዕቅድ ዕይታው ዕይታውን ዕይታውንም ዕድሜዎ ዘላቂ ዘመን ዘምኗል ዘንድ ዘዴ ዘዴው ዘግተው
ዘግቶ ዘግየት ዘግይተው ዘግይቶ ዘግይቷል ዙሪያ ዙሪያው ዙሪያውን ዙር ዛሬ ዛሬን ዛሬው ዛቻ ዜናውን ዜናዎች ዝማኔ ዝማኔው ዝማኔውን ዝማኔዎቹን ዝማኔዎቻቸውን ዝማኔዎች ዝማኔዎችን ዝርዝሩ ዝርዝሩን ዝርዝር ዝርዝርም ዝርዝሮቹ ዝርዝሮቹን ዝርዝሮች ዝርዝሮችን
ዝቅተኛ ዝንባሌያቸው ዝግጁ ዝግጅቱን የ የሁለቱ የሁሉም የሁሉንም የህትመት የሆነ የሆነን የሆነው የሆነውን የሆኑ የሆኑበት የሆኑት የለም የለወጡትን የለውም የለዎትም የሉም የሉትም የሊንኩ የላቸውም የላከ የላከልዎትን የላከበት የላከው የላከውን የላኩ
የላኩበት የላክነውን የላይኛው የላይኛውን የሌለ የሌለው የሌለውን የሌሉ የሌሉት የሌሉትን የሌላ የሌላቸው የሌላቸውን የሌላን የሌሎች የሐዋርያት የሕዝብ የመለሱትን የመለያ የመለያው የመላክ የመመለሻ የመመሪያ የመመሪያው የመመሪያዎቹ የመመሪያዎቹን
የመመሪያዎቻቸው የመመሪያዎቻቸውን የመምረጫ የመረጠውን የመረጡት የመረጡትን የመረጧቸው የመረጧቸውን የመስክ የመቀላቀል የመቀጠያ የመቅረጫ የመተግበሪያ የመተግበሪያው የመተግበሪያውን የመተግበሪያዎ የመነሻ የመነሻውን የመናገሪያ የመከተል የመከፋፈያ የመዘገቡ
የመዝሙራት የመደመር የመደብር የመጀመሪያ የመጀመሪያው የመጀመሪያውን የመጀመሪያዎቹን የመገናኛ የመጋበዝ የመግቢያ የመጠቀም የመጡ የመጡላቸው የመጡበትን የመጡትን የመጣ የመጣበትን የመጣው የመጣውን የመጨረሻ የመጨረሻው የመጨረሻውን የመጨረሻዎቹን የመጫኛ
የመጻሕፍት የመጽሐፉ የመጽሐፉም የመጽሐፉን የመጽሐፍ የመፈተሻ የሚሄደው የሚሄደውን የሚሄዱ የሚሄድ የሚሄድበትን የሚሆኑ የሚሆኑትን የሚሆን የሚሆንበትን የሚለወጠው የሚለው የሚለውን የሚለውጡት የሚላከውን የሚላኩ የሚላክ የሚል የሚልከውንና የሚመለሰው የሚመለሱ
የሚመለስ የሚመለከተውን የሚመለከቱ የሚመለከቱበት የሚመለከታቸው የሚመለከት የሚመልሱት የሚመልሱትን የሚመልሳቸው የሚመልሷቸውን የሚመረጡ የሚመረጡትን የሚመረጥ የሚመሩ የሚመራ የሚመርጠው የሚመርጡ የሚመርጡበትን የሚመርጡት የሚመርጡትን የሚመርጧቸው
የሚመሳሰለውን የሚመሳሰሉት የሚመሳሰሉትንም የሚመሳሰል የሚመክረው የሚመጡ የሚመጡበት የሚመጡት የሚመጣው የሚመጣውን የሚሞላ የሚሠሩበት የሚሠሩበትም የሚሠሩበትን የሚሠሩባቸው የሚሠሩት የሚሠሩትን የሚሠራለት የሚሠራበት የሚሠራበትን የሚሠራው የሚረዱ የሚረዱት
የሚረዳ የሚረዳቸውን የሚረዳው የሚረዳውንና የሚረዳዎትን የሚረዷቸው የሚረጋጉት የሚሰሙት የሚሰማ የሚሰማቸው የሚሰማውን የሚሰሟቸውንና የሚሰረዘው የሚሰሩበትን የሚሰራውን የሚሰርዙበትን የሚሰካ የሚሰይሙበትንና የሚሰጠው የሚሰጡ የሚሰጣቸው የሚሰጥበትን
የሚስማሙበትንና የሚስማማ የሚስተካከሉ የሚስተካከል የሚሸፍነው የሚሸፍን የሚሽከረከር የሚቀለም የሚቀላቀለው የሚቀላቀል የሚቀመጥ የሚቀረጸው የሚቀረጸውን የሚቀረጹ የሚቀረጽ የሚቀሩ የሚቀራረቡ የሚቀርበው የሚቀርበውን የሚቀርቡትን የሚቀርብ የሚቀርጸውን
የሚቀርጹበትን የሚቀርጹት የሚቀርጹትና የሚቀርጽበት የሚቀርጽበትን የሚቀርጿቸው የሚቀርጿቸውን የሚቀየሩት የሚቀይረውን የሚቀዳ የሚቀጥለው የሚቃኘው የሚቃኘውን የሚቃኙትን የሚቃኝ የሚቆየው የሚቆጠረው የሚባለው የሚተረጉመው የሚተረጉመውን የሚተረጉሙበት
የሚተረጉሙበትን የሚተረጉሙት የሚተረጉሙትን የሚተረጎመው የሚተረጎመውን የሚተዉዋቸው የሚታተሙትን የሚታከሉ የሚታከል የሚታየው የሚታዩ የሚታይ የሚቻለው የሚችለው የሚችለውን የሚችሉ የሚችሉበትን የሚችሉት የሚችሉትን የሚችላቸው የሚችላቸውን የሚችል የሚችልን
የሚችሏቸውን የሚነበበው የሚነበብ የሚነድድ የሚነገረው የሚነገሩ የሚነገርበት የሚነጻጸር የሚና የሚናው የሚናገረው የሚናገረውን የሚናገሩበት የሚናገሩበትን የሚናገሩትን የሚናገር የሚናገርበትን የሚኖሯቸው የሚከተለውን የሚከተሉት የሚከተሉትን የሚከታተሉት
የሚከናወንበት የሚከናወንበትን የሚከፈተው የሚከፋፈሉ የሚከፋፈልባቸው የሚከፋፍሉበት የሚከፋፍልባቸው የሚከፍሉበትን የሚከፍል የሚከፍተው የሚከፍተውን የሚከፍቱት የሚከፍት የሚካተቱ የሚካተቱትን የሚወርዱትን የሚወርድ የሚወስደው የሚወክሉ የሚወገደውን የሚውልበት
የሚዘረዝር የሚዘጋጀውንና የሚዘጋጁ የሚዘጋጅ የሚዛመዱትን የሚዛመድ የሚያልቁበትን የሚያልቅ የሚያልቅበትን የሚያልፉባቸው የሚያልፍባቸው የሚያልፍባቸውን የሚያመለክተው የሚያሰማውን የሚያሰባስበው የሚያሰባስባቸው የሚያሳትመውን የሚያሳየው የሚያሳየውን የሚያሳዩ
የሚያሳዩትን የሚያሳዩአቸውን የሚያሳይ የሚያስቀምጠውን የሚያስቀምጡት የሚያስቀምጡትን የሚያስተሳስሩት የሚያስተዳድረው የሚያስተዳድረውን የሚያስተዳድሩ የሚያስተዳድሩትን የሚያስተዳድር የሚያስታውሱት የሚያስችል የሚያስከፋ የሚያስገቧቸውን የሚያስጨንቁኝ
የሚያስፈልገው የሚያስፈልገውን የሚያስፈልጋቸው የሚያስፈልጋቸውን የሚያስፈልግዎ የሚያስፈልግዎት የሚያስፈልግዎትን የሚያቀርበው የሚያቀርቡትን የሚያቀርባቸውን የሚያቆየው የሚያበረታታ የሚያበቃበት የሚያበቃው የሚያብራራ የሚያትመው የሚያትመውን የሚያትሙበትን
የሚያትሙትን የሚያነበው የሚያነበውን የሚያነቡት የሚያነቡትና የሚያነቧቸውን የሚያናግርዎትን የሚያንቀሳቅሱት የሚያከናውነው የሚያከናውኑት የሚያካትተው የሚያክለው የሚያክሉት የሚያክሉትን የሚያክላቸው የሚያክሏቸው የሚያወርደውን የሚያዋቅሩ የሚያውቀውን የሚያውቁት
የሚያውቃቸውን የሚያውቅ የሚያውቅዎት የሚያውቋቸውን የሚያዘጋጁት የሚያዘጋጁትን የሚያዘጋጅ የሚያየው የሚያየውን የሚያዩት የሚያዩትን የሚያደርጉ የሚያደርጉበት የሚያደርጉት የሚያደርጉትን የሚያደርግ የሚያደርግበት የሚያዳምጠው የሚያዳምጠውን የሚያገለግል
የሚያገናኟቸው የሚያገኘው የሚያገኙበትን የሚያገኙት የሚያገኙትን የሚያገኛቸው የሚያገኟቸውን የሚያጋሩ የሚያጋሩትን የሚያጋራ የሚያጋራበትን የሚያጋራቸውን የሚያጋራው የሚያጋራውን የሚያጋሯቸው የሚያጋሯቸውን የሚያግደው የሚያጠናቅቀውን የሚይዘው የሚይዘውን
የሚደመጥ የሚደረገው የሚደረጉትን የሚደረግ የሚደረግበት የሚደርሰው የሚጀምረው የሚጀምሩ የሚጀምሩበትን የሚጀምሩበትንና የሚጀምርበትን የሚጀምርበትንና የሚገልጽ የሚገመት የሚገመገም የሚገመግም የሚገቡበት የሚገቡበትን የሚገቡት የሚገቡትን የሚገባ የሚገባቸው
የሚገባው የሚገባውን የሚገነቡት የሚገናኙበት የሚገናኝ የሚገኙት የሚገኙትን የሚገኝ የሚገኝበት የሚገኝባቸው የሚገኝባቸውን የሚጋሩ የሚጋራ የሚጠሩበት የሚጠሩት የሚጠራ የሚጠራበት የሚጠራው የሚጠቀመው የሚጠቀመውን የሚጠቀሙ የሚጠቀሙበት የሚጠቀሙበትን
የሚጠቀሙባቸው የሚጠቀሙት የሚጠቀማቸውን የሚጠቀም የሚጠቀምበት የሚጠቀምበትን የሚጠቀምባቸውን የሚጠቅሱ የሚጠብቀው የሚጠብቀውም የሚጠብቀውን የሚጠብቁ የሚጠብቅ የሚጠብቅበትን የሚጠብቅዎትን የሚጠየቀው የሚጠየቀውን የሚጠየቁት የሚጠይቀው የሚጠይቀውን የሚጠይቁ
የሚጠይቅ የሚጥስ የሚጥሷቸው የሚጨመሩ የሚጫወተውና የሚጫወተውን የሚጫወት የሚጭንበትን የሚጻፈው የሚጽፉት የሚጽፉትን የሚጽፋቸው የሚጽፍ የሚፈልገው የሚፈልገውን የሚፈልጉትን የሚፈልግ የሚፈልጓቸው የሚፈቅደውን የሚፈቅዱት የሚፈቅድለትን የሚፈተሸው
የሚፈተሹባቸውን የሚፈተሽበት የሚፈትሸው የሚፈትሸውን የሚፈትሹ የሚፈትሹት የሚፈትሹትን የሚፈትሹትንና የሚፈጠረው የማረጋገጫ የማስመጫ የማስተዳደር የማስታወሻዎቹን የማስገባት የማኅበረሰቡ የማኅበረሰብ የማን የማንም የማውረጃ የማውቃቸው የማያ የማያስተላልፉት
የማያስፈልጋቸውን የማያስፈልግ የማይስማሙ የማይቀየረውን የማይችለው የማይችላቸው የማይዛቸው የማይገባ የማይጠቀምባቸው የማዳመጫ የማጋሪያ የማጋራት የማጣቀሻ የምልክቶች የምርመራ የምትኬ የምትኬው የምትኬውን የምችላቸው የምንባብ የምንጩ የምዕራፍ የሞባይል
የሠሩባቸው የሠሩት የሠሩትን የሠራው የሠራውን የሠሯቸው የሥራ የሥራው የሥራውን የረዳት የረዷቸው የሪፖርቶች የራሱ የራሱን የራሱንም የራሳቸው የራሳቸውን የራሳችንን የራስ የራስዎ የራስዎን የርዕሶችን የሰሙትን የሰንጠረዥ የሰውየውን የሰዎች የሰዎችን
የሰየሙትን የሰጡት የሰጡትን የሰጧቸው የሱ የሳጥን የስህተት የስልኩ የስልኩን የስልክዎን የስሙን የስሪቱን የስሪት የስብስቡ የስብስቡን የስዕሉ የስዕሎች የሽማግሌዎች የሽፋን የቀለም የቀረበ የቀረበው የቀረበውን የቀረቡ የቀረቡትን የቀረው የቀረጸው የቀረጸውን
የቀረጹ የቀረጹት የቀረጹትን የቀረጻ የቀረጻው የቀረጿቸው የቀሩ የቀሩት የቀደመው የቀዳ የቀድሞ የቀድሞው የቀድሞውን የቀጠለ የቀጥታ የቁልፍ የቁራጩ የቁራጮቹን የቁጥር የቁጥሮቹ የቁጥሮች የቃሉ የቃሉን የቃላት የቃል የቅርብ የቅዱሳት የቅጂ የቆመ የቆመበት
የቆሻሻ የቆየ የቆየው የቆየውን የቋንቋ የቋንቋን የቋንቋው የቋንቋውን የቋንቋዎች የቋንቋዎችን የበለጠ የበራውን የበዛበትን የበይነመረብ የበፊቱ የቡድኑ የቡድኑን የቡድን የቡድንዎ የቡድንዎን የባህል የባለቤትነት የባንዲራ የቤተ የብሉይ የቦታዎች የተለመደው
የተለመዱትን የተለወጠው የተለወጠውን የተለወጠውንና የተለየ የተለያየ የተለያዩ የተላለፈውን የተላከ የተላከው የተላከውን የተላኩ የተመለሰ የተመላሽ የተመሠረተ የተመረጠ የተመረጠው የተመረጠውን የተመረጡትን የተመሳሰለ የተመን የተመከረ የተመከሩ የተመከሩት
የተመዘገበ የተመዘገበው የተሞላው የተሠሩ የተሠሩት የተሠራ የተሠራበት የተሠራበትን የተሠራባቸው የተሠራው የተሠራውን የተረሳ የተረዱትና የተረዱትን የተረዱትንና የተረጋገጠ የተረጋጋ የተሰመረበትን የተሰመረባቸው የተሰማውን የተሰረዘ የተሰራ የተሰጠ የተሰጠው
የተሰጠውን የተሳሳተ የተሳሳቱ የተስተካከለ የተስተካከለውን የተሻለ የተሻሻለ የተሻሻለበት የተሻሻለው የተሻሻሉ የተቀመጠ የተቀመጠበት የተቀመጠው የተቀመጠውን የተቀመጡ የተቀረጸ የተቀረጸው የተቀረጸውና የተቀረጸውን የተቀረጸውንና የተቀረጹ የተቀረጹና የተቀራረቡ
የተቀየረ የተቀየሩ የተቀዳ የተቆለፈ የተቆለፈበት የተቆለፉ የተቆጠረ የተበላሸ የተበላሹ የተባለውን የተተወ የተተወበትን የተተዉትን የተነበቡት የተነገረ የተነገረው የተነገረውን የተናገረውን የተናገሩት የተናገሩትን የተናገሩትንም የተናገሩትንና የተከሰቱ
የተከናወነበት የተከናወነው የተከናወኑ የተከፈተ የተከፈተውን የተከፈቱ የተወሰነ የተወሰነው የተወሰኑ የተወሰደው የተወገዱ የተዘመነው የተዘረዘረው የተዘረዘሩ የተዘጋጀ የተዘጋጀውን የተዘጋጁ የተዘጋጁትን የተዛማጅ የተያዘ የተያያዘ የተያያዙ የተደረደሩ የተደረገ
የተደረገበት የተደረገበትን የተደረገባቸውን የተደረገውን የተደረጉ የተደረጉት የተደበቀ የተጀመረበት የተገመገመው የተገመገመውን የተገናኘ የተገናኘው የተገናኙ የተገኘ የተጋራ የተጋራበት የተጋራው የተጋራውን የተጠላው የተጠቀመበት የተጠቀሙበት የተጠቀሙበትን
የተጠቆመ የተጠቆመውን የተጠቆሙት የተጠበቀ የተጠናቀቀ የተጠናቀቀውን የተጠናቀቁ የተጠናቀቁት የተጠየቀ የተጠየቁ የተጠየቁባቸው የተጠየቁት የተጨመረ የተጫወተ የተጫወተው የተጫወተውን የተጻፈ የተጻፈበት የተጻፉትን የተፈቀደውን የቲክ የታሪክ የታተመው የታተመውን
የታከለ የታከሉ የታገዱ የት የትርጉም የትኛው የትኛውም የትኛውን የትኛውንም የትኞቹ የትኞቹን የትክክለኛነት የትክክል የትየባ የቻለውን የችግር የኋለኞቹ የነበረ የነበረው የነበረውን የነበረዎትን የነበሩ የነበሩበትን የነበሩባቸውን የነበሩትን የነበሩትንም
የነበራቸውን የነኳቸው የነፃ የኔፓሊ የንግግር የአሃዞቹን የአማካሪ የአማካሪው የአሠራር የአሮጌው የአሳሹ የአሳሹን የአቃፊዎቹ የአቃፊዎቹን የአባሉን የአባላቱን የአባላት የአብነቱ የአብነቱን የአብነት የአቻ የአንቀጽ የአንድ የአንድን የአካባቢው የአካባቢውን
የአያቶቻችን የአዲሱን የአዲስ የአድማጭ የአድማጮች የአገልጋይ የአገር የአገሮችን የአጠቃቀም የኢሜይል የኢንተርኔት የእርስዎ የእርስዎም የእርስዎን የእርስዎንና የእሱ የእሷ የእነሱ የእነሱን የእነዚህ የእነዚህን የእኔ የእንኳን የእንግሊዝኛ የእኛ የእያንዳንዱ
የእያንዳንዱን የእያንዳንዳቸውን የእድገት የከበደ የከበደው የከበደዎትን የከፈቷቸው የካሜራ የካርታ የካርታው የክትትል የክፍሉ የክፍሉን የክፍል የክፍሎች የኮምፒውተርዎን የወረደውን የወረዱ የወሩን የወሰዱ የወደፊት የዋለ የውርዶች የውጭ የዓለም የዓለምን
የዓይኑ የዘዴው የዚህ የዚህን የዚያ የዚያን የዚፕ የዛሬ የዝርዝሩ የዝርዝሩን የዝርዝር የየትኛው የየትኛውም የያዘ የያዘው የያዘውን የያዙ የያዛቸው የያዟቸው የይለፍ የይዘቱ የይዘት የደረሰ የደረሰበት የደረሰበትን የደረሰውን የደረሱ የደረሱት የደረጃው
የደረጃውን የደረጃዎቹ የደረጃዎች የድምፅ የድረ-ገጹን የድርጅቱ የድርጅቱን የድርጅት የድርጅትዎ የድርጅትዎን የድርጅቶችዎን የጀመረበት የጀመሩ የጀርባ የገበታውን የገቡ የገቡበት የገቡበትን የገቢ የገባ የገባበትን የገጹ የገጹን የገጽ የጋራ የጋራውን
የጋበዘዎት የጋበዘዎትን የግላዊነት የግል የግምገማ የግምገማውን የግርጌ የግብዣ የግብዣውን የግዴታ የግድ የጎደለውን የጎደሉ የጠየቁት የጠየቁትና የጠየቁትን የጠፋ የጠፋው የጥቅሱ የጥቅስ የጥናት የጥያቄ የጨመረ የጨመሩት የጨረሰበት የጸደቀ የጸዱትን የጸዳው
የጸዳውን የጻፉት የጻፉትን የጻፉትንና የጽሑፉ የጽሑፍ የፈለጉትን የፈቃዱን የፋይልዎ የፋይሎቹ የፋይሎቹንና የፋይሎችዎን የፍላሹን የፍተሻ የፍተሻውን የፍጥነትና ያ ያህሉ ያህል ያለ ያለቀ ያለቀለት ያለበት ያለበትን ያለባቸው ያለባቸውን ያለብዎት ያለን ያለው
ያለውና ያለውን ያለውንና ያለዎት ያለዎትን ያለዚህ ያለፈው ያለፈውን ያለፉ ያለፉት ያሉ ያሉበት ያሉበትን ያሉባቸውን ያሉት ያሉትን ያሉዎት ያሉዎትን ያላለፈውን ያላቸው ያላቸውን ያላገኘን ያልሆነ ያልሆነን ያልሆኑ ያልላኩ ያልመለሰው ያልመጡትን ያልቀረጻቸውን
ያልቃል ያልበቃቸው ያልተላከ ያልተላኩ ያልተመለሰውን ያልተመሳሰሉ ያልተመከረ ያልተመከሩ ያልተሞሉ ያልተሞላ ያልተረጋገጠ ያልተቀረጸ ያልተቀረጹ ያልተቀበላቸው ያልተቆጠረላቸው ያልተከናወነው ያልተከናወኑ ያልተከፈተ ያልተካተተ ያልተወሰዱ ያልተያያዘ ያልተደረገበት
ያልተጀመረ ያልተገነባ ያልተገኘ ያልተጫነ ያልታወቀ ያልነበረበት ያልወረዱ ያልደረሰ ያልደረሱ ያልጀመሩ ያልፋል ያሏቸው ያመለክታል ያመሳስሉ ያመጣሉ ያመጣል ያመጣቸዋል ያመጣዋል ያም ያምኑት ያምጡ ያምጧቸው ያሟሉ ያረጁ ያረጋግጡ ያረጋግጡና ያረጋግጣሉ
ያረጋግጣል ያርትዑ ያርትዑዋቸው ያሰባስባል ያሰፍራል ያሳተመው ያሳተመውን ያሳንሱት ያሳየዋል ያሳየዎት ያሳዩ ያሳዩታል ያሳዩት ያሳዩአቸው ያሳያሉ ያሳያል ያሳያልም ያሳይዎታል ያስለቅቁ ያስለቅቁና ያስመጡ ያስመጧቸው ያስማማቸዋል ያስሱ ያስቀመጠውን ያስቀመጡት
ያስቀመጡትን ያስቀምጠዋል ያስቀምጡ ያስቀምጡት ያስቀምጡና ያስቀምጣሉ ያስቀምጣል ያስቀምጣልም ያስቀምጧቸውና ያስተላልፈዋል ያስተላልፋል ያስተሳስረዋል ያስተሳስሩ ያስተሳስራል ያስተካክሉ ያስተካክሉት ያስተዋሉትን ያስተዳድራሉ ያስተዳድራል ያስታውሳል ያስችላሉ
ያስችላል ያስችልዎታል ያስወገደው ያስወገደውን ያስወገዱት ያስወገዳቸው ያስወግደዋል ያስወግዱ ያስወግዱት ያስወግዱኝ ያስወግዳሉ ያስወግዳል ያስወግዳቸዋል ያስወጡት ያስወጣል ያስወጣዋል ያስወጣዎታል ያስጀምሩ ያስገቡ ያስገቡት ያስገቡና ያስገባል ያስገባቸዋል
ያስገባዋል ያስገባዎታል ያስገባዎታልም ያስገባዎት ያስገቧቸው ያስፈልገዋል ያስፈልጋል ያስፈልጋቸዋል ያስፈልግዎታል ያስፍሩት ያሸጋግርዎታል ያሻሽሉት ያቀረበው ያቀረበውን ያቀረቡትን ያቀረቧቸው ያቀራርቡና ያቀርባል ያቁሙ ያቁሙት ያቅርቡ ያቆመዋል ያቆማሉ ያቆማል
ያቆምና ያቆየበትን ያቆየዋል ያቆዩ ያቆዩታል ያቆዩት ያቆዩና ያቆዩዋቸው ያቆያል ያቆያቸዋል ያቆይዎታል ያቋርጣል ያበሩት ያበራ ያበራል ያበራውን ያበቃል ያብሩ ያብሩት ያብሩትና ያብራሩልኝ ያብራራል ያተሙት ያትመዋል ያትሙ ያትሙታል ያትሙት ያትማሉ ያትማል
ያትሟቸዋል ያነሰ ያነሱ ያነሳላቸዋል ያነሳል ያነሳዋል ያነበዋል ያነባል ያነጣጥሩ ያነጣጥሩታል ያነጣጥሩት ያነጣጥሩና ያነጻጽረዋል ያነጻጽራል ያኔ ያንሱ ያንሸራትቱ ያንሸራትቱት ያንሸራትቱና ያንቀሳቅሰዋል ያንቀሳቅሱ ያንቀሳቅሱት ያንብቡ ያንብቡት ያንብቡትና
ያንብቡና ያንኑ ያንን ያኛው ያከለው ያከለውን ያከሉትን ያከላቸው ያከናውኑ ያከፋፍላሉ ያካተቱትን ያካትቱ ያካትታል ያክለዋል ያክሉ ያክሉበት ያክሉት ያክሉና ያክላሉ ያክላል ያክላቸዋል ያወረደውን ያወረዱት ያወርዱታል ያወርዳሉ ያወርዳል ያወዳድሯቸው ያወጣል
ያወጣዋል ያዋህዱ ያዋህዱት ያዋቅሩ ያው ያውለዋል ያውርዱ ያውርዱት ያውርዱና ያውቃሉ ያውቃል ያውቅዎታል ያውጡ ያውጡና ያዘምኑ ያዘምኑት ያዘምኑና ያዘምናል ያዘጋጀውን ያዘጋጁ ያዘጋጁት ያዘጋጁትን ያዘጋጃሉ ያዘጋጃል ያዘጋጃቸዋል ያዘጋጃቸውን ያዛውሩ ያዛውራል
ያዛውርዎታል ያየዋል ያዩታል ያዩአቸዋል ያዩዋቸዋል ያዩዋቸው ያያሉ ያያል ያያይዘዋል ያደረጉበት ያደረጉትን ያደረጓቸውን ያደርገዋል ያደርጉት ያደርጋሉ ያደርጋል ያዳመጠ ያዳመጠን ያዳምጠዋል ያዳምጡ ያዳምጡት ያዳምጡና ያዳምጣሉ ያዳምጣል ያዳምጥና ያድርጉ
ያድርጉበት ያድርጉት ያድሱ ያገለግላል ያገናኘዋል ያገናኙ ያገናኙት ያገናኛል ያገናኟቸው ያገኘዋል ያገኘው ያገኘውን ያገኙታል ያገኙትን ያገኛሉ ያገኛል ያገኛቸው ያገዷቸውን ያጋሩ ያጋሩታልም ያጋሩት ያጋራሉ ያጋራል ያጋራቸዋል ያጋራዋልም ያጋራው ያግኙ ያግኙት
ያግዛሉ ያግዟቸው ያግዱ ያጠቃልላቸዋል ያጠናል ያጠናቅቃል ያጠፉት ያጠፋል ያጠፋዋል ያጣል ያጣምራል ያጣሩ ያጣራል ያጥኑ ያጥፉ ያጥፉት ያጫውቱ ያጫውቱት ያጫውቱትና ያጫውታል ያጫውታልም ያጸድቃሉ ያጽዱ ይሁኑ ይሁን ይሁንታ ይሂዱ ይሄኛው ይሄዳሉ ይሄዳል ይህ
ይህም ይህን ይህንን ይህንንም ይህኛው ይሆናሉ ይሆናል ይለቃል ይለወጡ ይለወጣሉ ይለወጣል ይለዋል ይለውጡ ይለዩታል ይለያያሉ ይለያያል ይለጥፉ ይለጥፉት ይለፉ ይለፍ ይላል ይላኩ ይላኩልን ይላኩልኝ ይላኩት ይላካሉ ይላካል ይልቅ ይልከዋል ይልካል ይልክላቸዋል
ይልኳቸዋል ይመለሱ ይመለሱና ይመለሳል ይመለሳልም ይመለከታል ይመልሰዋል ይመልሱ ይመልሱታል ይመልሱት ይመልሳሉ ይመልሳል ይመልሳቸዋል ይመልሷቸው ይመልከቱ ይመልከቱት ይመልከቱና ይመልከቷቸው ይመረጣል ይመራዎታል ይመርጠዋል ይመርጣሉ ይመርጣል ይመስላል ይመከራል
ይመክረዋል ይመክራልም ይመዘገባል ይመዘግባል ይመዝግቡ ይመድቡ ይመድቡላቸው ይመድቡና ይመጣሉ ይመጣል ይሙሉ ይምረጡ ይምረጡት ይምረጡና ይምረጧቸው ይምከሩ ይሞላል ይሞክሩ ይሞክሩት ይሞክራል ይሠሩታል ይሠራሉ ይሠራል ይሥሩ ይሥሩለት ይሥሩት ይረሳል ይረዳሉ
ይረዳል ይረዳቸዋል ይረዳዋል ይረዳዎታል ይርዱ ይርዱን ይሰላል ይሰሙታል ይሰማል ይሰማዋል ይሰረዝ ይሰርዘዋል ይሰርዙ ይሰርዛሉ ይሰርዛል ይሰቅላል ይሰበስባል ይሰኩ ይሰኩት ይሰይሙ ይሰይሙት ይሰጠዋል ይሰጣሉ ይሰጣል ይሰጣቸዋል ይሰፍራል ይሳሉ ይሳሉት ይስሙ
ይስሙት ይስሙና ይስማማሉ ይስማማል ይስቀሉ ይስቀሏቸው ይስተካከላል ይስጡ ይስጡት ይስጡትና ይስጡን ይሸብልሉ ይሸጋገራሉ ይሸጋገራል ይሸፍናሉ ይሸፍናል ይሻላል ይሻሩ ይሻሩት ይሽራሉ ይቀለብሳል ይቀላቀሉ ይቀላቀሉታል ይቀላቀላሉ ይቀላቀላል ይቀላቅላል ይቀልብሱ
ይቀልብሱት ይቀመጣሉ ይቀመጣል ይቀረጻሉ ይቀረጻል ይቀሩታል ይቀራል ይቀርባሉ ይቀርብላቸዋል ይቀርጸዋል ይቀርጹታል ይቀርጻሉ ይቀርጻል ይቀበሉ ይቀበሉታል ይቀበሉት ይቀበላሉ ይቀበላል ይቀየራል ይቀያየራል ይቀይረዋል ይቀይሩ ይቀይሩት ይቀይራሉ ይቀይራል ይቀዳል
ይቀዳዋል ይቀጥሉ ይቀጥላሉ ይቀጥላል ይቁም ይቁረጡት ይቃኙ ይቃኙት ይቃኛል ይቅረጹ ይቅረጹት ይቅረጻቸው ይቅዱ ይቅዱት ይቆለፋል ይቆልፉ ይቆማል ይቆዩ ይቆያሉ ይቆያል ይቆይ ይቆጠራል ይቆጥራል ይቆጥራቸዋል ይበሉ ይበሉት ይበልጣሉ ይበልጥ ይበራል ይበቃል
ይበትኑ ይበትናል ይባላል ይተላለፋሉ ይተረጉማሉ ይተረጉማል ይተርከዋል ይተርኩት ይተርካል ይተርጉሙ ይተካል ይተካዋል ይተወዋል ይተዉ ይተዉታል ይተዉት ይተዋሉ ይተዋል ይተዋቸዋል ይተዋቸው ይተውት ይተይቡ ይተይቡት ይታተማሉ ይታከላሉ ይታከላል ይታያሉ ይታያል
ይታያልም ይታያቸዋል ይቻላል ይቻል ይችላሉ ይችላል ይነሳል ይነበባል ይነኩና ይነካሉ ይነካል ይነገርዎታል ይነጋገሩ ይነግራል ይነግርዎታል ይናገሩ ይናገሩታል ይናገሩት ይናገራሉ ይናገራል ይንኩ ይንኩት ይንኩና ይንገሩ ይንገሩን ይኖረዋል ይኖርበታል ይኖርባቸዋል
ይኖርብዎታል ይከልክሉ ይከልክሉት ይከተለዋል ይከተለው ይከተሉ ይከተሉት ይከተላሉ ይከተላል ይከናወናሉ ይከናወናል ይከፈታሉ ይከፈታል ይከፈትና ይከፋፈላል ይከፋፈል ይከፋፍሉ ይከፋፍሉት ይከፋፍላል ይከፍተዋል ይከፍተዋልም ይከፍታሉ ይከፍታል ይክፈቱ ይክፈቱት
ይክፈቱና ይኸውና ይወርዳሉ ይወርዳል ይወስኑ ይወስናሉ ይወስናል ይወስዳል ይወቁ ይወያዩ ይወገዳል ይወገድ ይወጣሉ ይወጣል ይውላል ይውረድ ይውሰዱ ይውጡ ይዘሉታል ይዘላል ይዘምናል ይዘምን ይዘረዝራል ይዘቱ ይዘቱን ይዘታችን ይዘት ይዘትን ይዘትዎ ይዘትዎን
ይዘዋቸው ይዘው ይዘውት ይዘጋል ይዘጋጁ ይዘጋጃሉ ይዘጋጃል ይዛወራሉ ይዛወራል ይዝለሉ ይዝጉ ይዞ ይዞራል ይዞታል ይዟል ይያዙ ይያዙት ይይዘዋል ይይዛሉ ይይዛል ይደመራሉ ይደምቃል ይደረደራል ይደረጋሉ ይደረጋል ይደረግበታል ይደረግባቸዋል ይደርሳሉ ይደርሳል
ይደርሳቸዋል ይደርሷቸዋል ይደርድሩ ይደበቃሉ ይደብቀዋል ይደብቁ ይደብቃል ይደብቋቸው ይጀምሩ ይጀምራሉ ይጀምራል ይገልጻል ይገመግመዋል ይገመግማል ይገምግሙት ይገባሉ ይገባል ይገናኙ ይገናኙና ይገናኛል ይገኛሉ ይገኛል ይጋሩ ይጋራሉ ይጋራል ይጋብዙ ይግለጹ
ይግቡ ይጎትቱ ይጎትቱት ይጠራል ይጠራዋል ይጠቀሙ ይጠቀሙበታል ይጠቀሙበት ይጠቀሙት ይጠቀማሉ ይጠቀማል ይጠቀምበታል ይጠቁማል ይጠቁራል ይጠቅማል ይጠቅሳሉ ይጠቅሳል ይጠበቅብዎታል ይጠብቁ ይጠብቁታል ይጠብቁና ይጠብቃሉ ይጠብቃል ይጠናቀቃል ይጠንቀቁ ይጠይቁ
ይጠይቃሉ ይጠይቃል ይጠይቋቸው ይጠፋሉ ይጠፋል ይጣሉ ይጣል ይጥላል ይጥቀሱ ይጨመራል ይጨምረዋል ይጨምሩ ይጨምራል ይጨምሯቸው ይጨርሰዋል ይጨርሱ ይጨርሱታል ይጨርሱት ይጨርሱትና ይጨርሱና ይጨርሳል ይጨርሷቸው ይጫኑ ይጫኑት ይጫናሉ ይጫወታል ይጸዳሉ ይጻፉ
ይጻፉት ይጻፋል ይጻፏቸው ይጽፋል ይጽፍልዎታል ይፈልጉ ይፈልጉት ይፈልጉና ይፈልጋሉ ይፈልጋል ይፈቅዳል ይፈተሻሉ ይፈትሸዋል ይፈትሹ ይፈትሹታል ይፈትሹና ይፈትሻሉ ይፈትሻል ይፈትሿቸዋልም ይፈጥራል ይፋ ይፍቀዱ ይፍቀዱት ይፍጠሩ ደህና ደህንነቱ ደመና ደማቅ
ደረሰኞች ደረጃ ደረጃና ደረጃን ደረጃው ደረጃውን ደረጃዎቹ ደረጃዎቹና ደረጃዎቹን ደረጃዎቹንም ደረጃዎቹንና ደረጃዎች ደረጃዎችን ደርሰዋል ደርሷል ደቂቃ ደቂቃው ደቂቃዎች ደብተር ደብዛዛው ደንብ ደንቦቹን ደንቦች ደንቦችን ደንቦችዎን ደወሉ ደጋፊዎች ደግሞ ዳራ
ዳሽቦርድ ዳታ ዳግም ድምር ድምፁ ድምፁን ድምፃቸው ድምፃቸውን ድምፅ ድምፅና ድምፅዎን ድምፆች ድምፆችን ድረ-ገጽ ድረስ ድር ድርሻ ድርጅቱ ድርጅቱም ድርጅቱን ድርጅት ድርጅትን ድርጅትዎ ድርጅትዎም ድርጅትዎን ድርጅቶች ድርጅቶችን ድርጅቶችዎን ድንበር ጀምሮ
ጀምሯል ጅማሬ ጅምር ገልብጠው ገመድ ገመድም ገመገመው ገምጋሚ ገምጋሚን ገምጋሚው ገምጋሚዎች ገምጋሚዎችም ገምጋሚዎችና ገምግመዋል ገቢ ገቢር ገብተዋል ገብቶኛል ገብቷል ገና ገደማ ገደብ ገጸ ገጹ ገጹን ገጽ ገጽን ገጽዎ ገጽዎን ገጾች ገፍቷል ጉብኝት ጉዞ
ጉዳታቸው ጉድጓዱ ጊዜ ጊዜና ጊዜው ጊዜውን ጊዜዎ ጊዜዎቹን ጊዜዎች ጊዜያት ጋ ጋር ጋርም ግለሰቡን ግላዊነት ግልጽ ግማሹ ግማሽ ግምገማ ግምገማን ግምገማውን ግምገማዎ ግምገማዎቹና ግምገማዎቹን ግምገማዎች ግምገማዎችና ግምገማዎችን ግምገማዎችዎ ግምገማዎን ግራ
ግራጫ ግቡ ግቡን ግቡንና ግቤት ግቤቶች ግብ ግብዣ ግብዣው ግብዣውን ግብዣዎ ግብዣዎን ግን ግንኙነቱ ግንኙነቱን ግንኙነቱንም ግንኙነት ግንኙነትዎን ግዴታ ጎን ጎጂ ጠርዞቹን ጠቅ ጠብቀው ጠይቀዋል ጠይቀዎታል ጠይቃለች ጠይቆዎታል ጠይቋል ጠፍተዋል ጠፍተው
ጠፍቷል ጣቢያ ጣቢያዎን ጣትዎን ጥላቻ ጥሩ ጥሪ ጥቁር ጥቂት ጥቂቶቹን ጥቂቶች ጥቅም ጥቅስ ጥቅሶቹ ጥቅሶቹን ጥቅሶች ጥቅሶችን ጥናቱ ጥናቱን ጥናት ጥያቄ ጥያቄው ጥያቄውን ጥያቄዎ ጥያቄዎቹ ጥያቄዎቹን ጥያቄዎቻቸውም ጥያቄዎች ጥያቄዎችና ጥያቄዎችን ጥያቄዎችዎን
ጥያቄዎን ጥያቄያቸውን ጨምር ጨምሮ ጨምሯል ጨርሶ ጨርሻለሁ ጫን ጫጫታ ጫጫታን ጫጫታውን ጭነት ጮክ ጸድቷል ጸጥ ጸጥታ ጸጥታን ጽሑፉ ጽሑፉም ጽሑፉን ጽሑፍ ጽሑፍም ጽሑፍና ጽሑፍን ጽሑፎቹ ጽሑፎቻቸው ጽሑፎች ጽሑፎችን ጽንሰ ፈልገው ፈልግ ፈልጎ ፈቃዱ ፈቃዱን
ፈቃድ ፈቃድና ፈቃዶቹ ፈቃዶቹንና ፈቃዶች ፈታሽ ፈትሸዋል ፈትሸው ፈዘዝ ፈዛዛ ፈጣን ፈጥሮ ፈጽሞ ፊልም ፊልሞች ፊልሞችን ፊት ፊትና ፊደላት ፊደላትና ፊደል ፊደሎች ፊደሎችን ፋንታ ፋይሉ ፋይሉን ፋይሉንም ፋይላቸውን ፋይል ፋይልዎ ፋይልዎን ፋይሎቹ ፋይሎቹን
ፋይሎቹንም ፋይሎች ፋይሎችን ፋይሎችዎ ፋይሎችዎን ፋይሎችዎንም ፍለጋ ፍለጋውን ፍላሹ ፍላሹን ፍላሽ ፍርድ ፍተሻ ፍተሻም ፍተሻቸውን ፍተሻን ፍተሻው ፍተሻውም ፍተሻውን ፍተሻዎቹ ፍተሻዎቹን ፍተሻዎቻቸው ፍተሻዎች ፍተሻዎችና ፍተሻዎችን ፍተሻዎችንና ፍጥነት
ፍጥነትም ፍጥነትን ፎቶ ፕሮጀክትዎ ፕሮጀክቶች ፕሮግራምዎን ፖሊሲ ፖሊሲን ፖሊሲውን ፖርቱጋልኛ
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['my'] from regexp_split_to_table(btrim($w$
က ကင်မရာ ကင်မရာကို ကတည်းက ကတ် ကတ်ကို ကတ်ပေါ်တွင် ကတ်အတို ကနေ ကာလ ကာလနှင့် ကိန်းဂဏန်း ကိုက်ညီသည့် ကိုက်ညီသော ကိုက်ညီအောင် ကိုယ်တိုင် ကိုယ်ပိုင် ကိုလည်း ကိုးကားစရာ
ကိုးကားစာ ကိုးကားစာကို ကိုးကားစာသည် ကိုးကားအသံ ကုဒ် ကုဒ်က ကုဒ်ကို ကုဒ်ဆီ ကုဒ်တစ်ခု ကုဒ်တစ်ခုကို ကုဒ်နှင့် ကုဒ်ဖြင့် ကုဒ်များ ကုဒ်သည် ကုဒ်အသစ် ကုန်သွားပြီ
ကူညီနိုင်သည် ကူညီမည်နည်း ကူညီရန် ကူညီသည် ကူညီသူ ကူးထည့်ပါ ကူးယူခြင်း ကူးယူထားသည် ကူးယူပါ ကူးယူပြီး ကူးယူရန် ကူးယူသည် ကောင်းပြီး ကောင်းသည် ကော်လံ ကဲ့သို့ ကျန်
ကျန်မည် ကျန်ရှိမည် ကျန်ရှိသည် ကျန်သည် ကျန်သည်ကို ကျန်သော ကျန်သေးသည် ကျမ်း ကျမ်းစာ ကျမ်းစောင် ကျမ်းညွှန်း ကျမ်းပိုဒ် ကျယ်သည် ကျော်ခဲ့သည် ကျော်ရန် ကျော်သည်
ကျွန်ုပ် ကျွန်ုပ်ကို ကျွန်ုပ်တို့ ကျွန်ုပ်ထံ ကြည့်ခြင်း ကြည့်နေသည် ကြည့်ပါ ကြည့်ပြီး ကြည့်ဖို့ ကြည့်ရန် ကြည့်ရုံသာ ကြည့်ရှုသူ ကြည့်သင့်သည် ကြည့်သည် ကြာ
ကြိုဆိုပါသည် ကြိုးစားမှု ကြိုးဖြင့် ကြေညာချက် ကွက်လပ် ကွင်းဆင်း ကွန်ပျူတာ ကွန်ရက် ကွန်ရက်ကို ကွန်ရက်ဖြင့် ကွန်ရက်သို့ ကွာနေသည် ကွဲပြားစွာ ခဏစောင့်ပါ ခဏရပ်
ခဏရပ်ထားသည် ခဏရပ်ပါ ခဏရပ်ရန် ခန့် ခရိုင် ခလုတ်က ခလုတ်ကို ခလုတ်များကို ခိုင်မာမှု ခု ခုကို ခုတွင် ခုနှင့် ခုဖြင့် ခုမှ ခုလုံး ခုသည် ခုအတွက် ခုအနက် ခေါင်းစဉ်
ခေါင်းစဉ်ကို ခေါင်းစဉ်မဲ့ ခေါ်သည့်အမည် ခေါ်သည် ခေါ်သနည်း ချက်ချင်း ချထားသည် ချန်ထားပါ ချန်ထားရန် ချန်ထားသည် ချရေးထားပါ ချိတ်ဆက်ပါ ချိတ်ဆက်ပြီး ချိတ်ဆက်မှု
ချိတ်ဆက်ရန် ချိတ်ဆက်ရမည် ချိတ်ဆက်သည် ချိတ်ထားသည် ချိတ်ထားသော ချိတ်ပါ ချိတ်ရန် ချိတ်သည် ချိန်ကာ ချိန်ပါ ချိန်ရမည် ချောင်း ချောင်းကို ခွင့်ပြုချက် ခွင့်ပြုပါ
ခွင့်ပြုပြီး ခွင့်မပြုပါ ခွဲခြားဖို့ ခွဲပါ ခွဲရန် ခွဲသည် ဂဏန်း ဂဏန်းတွက်စက် ငါ ငါး င်း င်းက င်းကို င်းကိုလည်း င်းတို့ င်းတို့က င်းတို့ကို င်းတို့ထဲမှ င်းတို့ထံမှ
င်းတို့နှင့် င်းတို့သည် င်းတို့အတွက် င်းတို့အား င်းတွင် င်းထားရာ င်းထဲရှိ င်းနှင့် င်းပေါ်တွင် င်းပေါ်ရှိ င်းဖြင့် င်းမပါဘဲ င်းမှ င်းရဲ့ င်းသည် င်းသို့
င်းသုံးသော င်းအတွက် င်းအပေါ် င်းအောက်တွင် ငြင်းခဲ့သည် ငြင်းခံရသည် ငြင်းပယ်သည် ငြင်းပါ ငြင်းရန် ငြင်းသည် စကင်နာကို စကင်ဖတ်ပါ စကင်ဖတ်ရန် စကင်ဖတ်သည် စကင်ဖတ်သူ
စကားပြော စကားဖြင့် စကားလုံး စကားလုံးကို စကားလုံးများ စကားလုံးအသစ် စကားဝှက် စကားဝှက်ကို စကားဝှက်အသစ် စက္ကန့် စက် စက်တွင်သာ စက်များ စက်များကို စက်မှ စက်ဝိုင်း
စက်ဝိုင်းက စက်အသစ်တွင် စက်အသစ်လား စင့်ခ် စင့်ခ်နှင့် စင့်ခ်လုပ် စစ် စစ်ဆေး စစ်ဆေးခဲ့သည် စစ်ဆေးခြင်း စစ်ဆေးခြင်းက စစ်ဆေးနည်း စစ်ဆေးနေသည် စစ်ဆေးပါ စစ်ဆေးပါတယ်
စစ်ဆေးပြီး စစ်ဆေးမည်ကို စစ်ဆေးမှု စစ်ဆေးမှုကို စစ်ဆေးမှုတွေ စစ်ဆေးရန် စစ်ဆေးသည့် စစ်ဆေးသည် စစ်ဆေးသူ စစ်ဆေးသူတွေက စစ်ဆေးသူများ စစ်ထုတ်မှု စစ်ထုတ်ရန် စစ်နေသည်
စစ်ပါ စစ်ပြီး စစ်ရန် စစ်သည် စည်းကမ်း စည်းကမ်းတူ စတင် စတင်ခဲ့သော စတင်ခြင်း စတင်ပါ စတင်ပါတယ် စတင်ပြီး စတင်မည် စတင်ရက်မှ စတင်ရန် စတင်ရာကို စတင်ရာနှင့် စတင်သည်
စတိုးမှ စပါ စပိန် စပြီဟု စပြီး စမည် စမ်းကြည့်ပါ စမ်းခဲ့ပြီး စရန် စသည် စာ စာကို စာကြည့်တိုက် စာကြောင်း စာကြောင်းက စာတစ်ကြောင်း စာတိုဖြင့် စာပိုဒ် စာဖြင့်
စာမျက်နှာ စာမျက်နှာကို စာမျက်နှာမှ စာရင်း စာရင်းကို စာရင်းဇယား စာရင်းတိုင်း စာရင်းတွင် စာရင်းထဲ စာရင်းထဲတွင် စာရင်းထဲသို့ စာရင်းနှင့် စာရင်းပြသည် စာရင်းမှ
စာရင်းရှိ စာရင်းသည် စာရင်းသို့ စာရင်းအဖြစ် စာရိုက်ပါ စာရွက်စာတမ်း စာလုံး စာလုံးမည်း စာသား စာသားကို စာသားထဲ စာသားထဲတွင် စာသားနှင့် စာသားသာ စာသားသို့ စာသားအဖြစ်
စီထားသော စီမံကိန်း စီမံခွင့် စီမံရန် စီမံသူ စီမံသူက စီမံသူတစ်ဦးက စီမံသူထံ စီမံသူထံမှ စီမံသူများသာ စီမံသူသာ စီမံသူအဖြစ် စီရန် စုစုပေါင်း စောင့်နေမည် စောင့်နေသည်
စောင့်နေသူ စောင့်နေသော စောင့်ပါ စောင့်ပြီး စောင့်သည် စောင် စောင်အနက် စောစီးစွာ ဆက် ဆက်စပ် ဆက်စပ်သော ဆက်တင်ကို ဆက်တင်တွင် ဆက်တင်များ ဆက်ထားခဲ့သည် ဆက်ထားပါ
ဆက်ထားပြီး ဆက်ထားမည် ဆက်ထားရန် ဆက်ထားသည် ဆက်ပါ ဆက်မျှဝေရန် ဆက်ရောက်နေဆဲ ဆက်ရှိနေမည် ဆက်ရှိမည် ဆက်လက် ဆက်လုပ်နေမည် ဆက်လုပ်ပါ ဆက်လုပ်မည် ဆက်လုပ်ရန် ဆက်လုပ်သည်
ဆက်ဝင်ထားမည် ဆက်သုံး ဆက်သွားမည် ဆက်သွားသည် ဆင့် ဆင့်အနက် ဆယ်မိနစ်အထိ ဆာဗာ ဆာဗာက ဆာဗာကို ဆာဗာတွင် ဆာဗာပေါ်တွင် ဆာဗာပေါ်ရှိ ဆာဗာပေါ်သို့ ဆာဗာမှ ဆာဗာသည် ဆာဗာသို့
ဆာလံ ဆိုတာ ဆိုတာကို ဆိုတာကိုပါ ဆိုတာနဲ့ ဆိုတာပါ ဆိုလိုတာပါ ဆိုလိုပါတယ် ဆိုလိုသည် ဆိုသည့် ဆိုသည်မှာ ဆုံးဖြတ်ချက် ဆုံးဖြတ်ပါ ဆုံးဖြတ်ရန် ဆုံးဖြတ်သည် ဆုံးရာကို
ဆူညံသံ ဆူညံသံကို ဆောင်းပါး ဆွာဟီလီ ဆွေးနွေးပါ ဆွဲချပါ ဆွဲတင်ပါ ဆွဲနိုင်သည် ဆွဲပါ ဆွဲရန် ဇယားကို ညှိ ညှိပေးသည် တခြား တခြားလူကို တဂါလော့ဂ် တင်ပါ တင်ရန် တင်သွင်းပါ
တင်သွင်းရန် တင်သွင်းသော တစ် တစ်ကြိမ် တစ်ကြိမ်သာ တစ်ခု တစ်ခုက တစ်ခုကို တစ်ခုခု တစ်ခုခုကို တစ်ခုခုအတွက် တစ်ခုချင်း တစ်ခုချင်းစီ တစ်ခုစီ တစ်ခုစီက တစ်ခုစီကို
တစ်ခုစီတွင် တစ်ခုစီအတွက် တစ်ခုတည်းသော တစ်ခုထက်ပို တစ်ခုမှ တစ်ခုလုံး တစ်ခုလုံးကို တစ်ခုသို့ တစ်ခုအဖြစ် တစ်ချိန်တည်း တစ်ဆင့် တစ်နေရာ တစ်ပတ်လျှင် တစ်ပြိုင်နက်
တစ်မိနစ် တစ်မျိုးတည်း တစ်ယောက် တစ်ရက်လျှင် တစ်ဝက်အထိ တစ်အုပ်လုံး တည်နေရာ တန်ဖိုးများ တန်းတစ်ခုစီ တပ်ပါ တပ်သည် တဘ်က တဘ်သို့ တဘ်အသစ်တွင် တာဝန်ပေးရန် တာဝန်ယူရန်
တိမ် တိုကင် တိုက်ရိုက် တိုင်ကြားပါ တိုင်ကြားရန် တိုးတက်မှု တိုးလာသည် တူညီသော တူသည် တောင်းဆိုပါ တောင်းဆိုရန် တောင်းဆိုသည် တောင်းဆိုသူ တောင်းပါ တောင်းပြီး
တောင်းမည် တောင်းရန် တောင်းသည် တွက်နေသည် တွင် တွင်လည်း တွေ့ခဲ့သည် တွေ့မည် တွေ့ရမည် တွဲသည် ထက် ထည့်တွက်သည် ထည့်ထားသည် ထည့်ထားသော ထည့်နိုင်သော ထည့်နေသည် ထည့်ပါ
ထည့်ပါမည် ထည့်ပေးပါ ထည့်ပေးရန် ထည့်ပေးသည် ထည့်ပြီး ထည့်ဖို့ ထည့်မည် ထည့်ရန် ထည့်ရန်နှင့် ထည့်သည် ထည့်သော ထည့်သွင်းရန် ထပ်စကင်ဖတ်ပါ ထပ်စမ်းပါ ထပ်စမ်းရန် ထပ်တင်ပါ
ထပ်ထည့်ရန် ထပ်နှိပ်ပါ ထပ်ပြ ထပ်ပြသည် ထပ်ပြောရန် ထပ်မံ ထပ်ရိုက်ပါ ထပ်ရွေးပါ ထပ်ရှာပါ ထပ်ရှာရန် ထပ်လုပ်ရမည် ထာဝရဘုရားသည် ထားခဲ့ပါ ထားခဲ့သည် ထားခဲ့သော ထားပါ ထားပြီ
ထားပြီး ထားမည်ကို ထားမည်နည်း ထားမလား ထားရန် ထားသည် ထားသော ထိန်းထားသည် ထိုကုဒ် ထိုင်း ထိုစက် ထိုနေရာတွင် ထိုနေရာမှ ထိုနေရာရှိ ထိုနေရာသို့ ထိုနေရာအထိ ထိုပုံစံ
ထိုဖိုင်တွင် ထိုဖုန်းတွင် ထိုဖုန်းမှ ထိုမတိုင်မီ ထိုသူကို ထိုအချိန်အထိ ထိုအမည်ဖြင့် ထိုအရာကို ထို့ကြောင့် ထို့ထက် ထို့နောက် ထုတ်ယူမှု ထုတ်ယူရန် ထုတ်ရန်
ထုတ်ဝေခဲ့သည် ထုတ်ဝေထားသော ထုတ်ဝေနေသည် ထုတ်ဝေပါ ထုတ်ဝေပြီး ထုတ်ဝေရန် ထုတ်ဝေလျှင် ထုတ်ဝေသည် ထုတ်ဝေသူ ထုတ်ဝေသူက ထုတ်ဝေသော ထုတ်သည် ထောက်ခံခြင်း ထဲ ထဲတွင် ထဲသို့ ထံ
ထံမှ ထွက်စေသည် ထွက်နိုင်သည် ထွက်ပါ ထွက်မလား ထွက်ရန် ထွက်လျှင် ထွက်သည် ထွက်သွား ထွက်သွားမည် ဒါက ဒါကတော့ ဒါကို ဒါကြောင့် ဒါမှမဟုတ် ဒီကုဒ်ကို ဒီတစ်ခုက ဒီနေရာကို
ဒီဖုန်းထဲမှာ ဒီမှာ ဒေသခံ ဒေါင်းလုဒ် ဓ ဓမ္မသစ် ဓမ္မသစ်ကျမ်း ဓမ္မဟောင်း ဓာတ်ပုံ နည်း နည်းနည်းသာ နည်းမှ နည်းလမ်း နည်းလမ်းကို နည်းသည် နမူနာ နမူနာများကို နာမည်တစ်ခု
နာရီ နာရီက နာရီသည် နားထောင်ပါ နားထောင်ပြီး နားထောင်ဖို့ နားထောင်မည့် နားထောင်မည် နားထောင်ရန် နားထောင်သည့် နားထောင်သူ နားထောင်သူက နားမထောင်ပါ နားလည်သည်
နားလည်သည်ကို နားလည်သော နိဒါန်းနှင့် နိုင်ငံ နိုင်ငံကို နီပေါ နီးနေသရွေ့ နေပါ နေရာ နေရာကို နေရာတွင် နေရာလွတ် နေရာလွတ်ရရန် နောက် နောက်ခံ နောက်ဆုံး နောက်ဆုံးထား
နောက်တစ်ခု နောက်တစ်ဆင့် နောက်တွင် နောက်ထပ် နောက်ပြန်ရန် နောက်မှ နောက်လူ နောက်လူက နောက်သို့ နေ့စဉ် နဲ့ နဲ့အတူ နံပါတ် နံပါတ်က နံပါတ်ကို နံပါတ်တစ်ခု နံပါတ်တပ်ပုံ
နံပါတ်သည် နှင့် နှစ် နှစ်ကြိမ် နှစ်ခု နှစ်ခုကို နှစ်ခုလုံး နှစ်ပတ် နှိပ်ကာ နှိပ်ပါ နှိပ်ပြီး နှိပ်လျှင် နှိပ်သည် နှုန်းဖြင့် ပင်မ ပင်မမှ ပစ်မှတ် ပစ်မှတ်ကို
ပစ်မှတ်နှင့် ပစ်မှတ်သို့ ပတ်သက် ပတ်သက်သော ပထမ ပထမကုဒ်ကို ပထမဆုံး ပထမတစ်ခုက ပထမအကြိမ် ပထမဦးစွာ ပမာဏ ပယင်းရောင် ပရင့်ထုတ်ပါ ပါ ပါနိုင်သည် ပါပါတယ် ပါမည် ပါရမည်
ပါလာပြီး ပါလာသည် ပါဝင် ပါဝင်ခဲ့သည် ပါဝင်စေရန် ပါဝင်နေသည် ပါဝင်ပြီးသား ပါဝင်မည် ပါဝင်ရန် ပါဝင်လိုသည် ပါဝင်သည့် ပါဝင်သည် ပါဝင်သော ပါသည် ပါသော ပါသွားမည် ပိတ်
ပိတ်ဆို့မှု ပိတ်ဆို့ရန် ပိတ်ထား ပိတ်ထားလျှင် ပိတ်ထားသည် ပိတ်နိုင်သည် ပိတ်ပါ ပိတ်ပြီး ပိတ်မိနေသော ပိတ်ရန် ပိတ်သည် ပို ပိုင်ရှင်က ပိုင်ရှင်ကို ပိုင်း ပိုစောအောင်
ပိုပေးရန် ပိုပြီး ပိုမြန်သော ပိုသစ်သော ပိုဟောင်းသော ပို့ ပို့ခဲ့သည် ပို့ခဲ့သူထံ ပို့ခဲ့သော ပို့ထားသော ပို့နိုင်သည် ပို့နေသည် ပို့ပါ ပို့ပေးသည် ပို့ပြီး
ပို့ပြီးသော ပို့မည် ပို့ရန် ပို့သည် ပို့သည်ကို ပုံ ပုံကို ပုံစံ ပုံစံက ပုံစံကို ပုံစံတစ်ခု ပုံစံတွင် ပုံစံထဲတွင် ပုံစံနှင့် ပုံစံများ ပုံစံများကို ပုံစံအသစ်
ပုံတစ်ပုံ ပုံနှစ်ပုံ ပုံနှိပ်ရန် ပုံပြင် ပုံပြင်များ ပုံများ ပုံများကို ပုံများနှင့် ပုံမှန် ပုံမှန်ထက် ပူဖောင်းက ပေါင်း ပေါင်းသည် ပေါ်စေရန် ပေါ်တူဂီ ပေါ်တွင်
ပေါ်ပုံကို ပေါ်မည် ပေါ်ရှိ ပေါ်လာတိုင်း ပေါ်လာမည် ပေါ်လာသည် ပေါ်သည် ပေး ပေးထားသည် ပေးထားသော ပေးနိုင်သည် ပေးပါ ပေးရန် ပေးသည့်အရာ ပေးသည် ပျက်လျှင် ပျောက်မည်
ပျောက်လျှင် ပျောက်သွား ပြင်ဆင် ပြင်ဆင်ခြင်း ပြင်ဆင်နေသည် ပြင်ဆင်ပါ ပြင်ဆင်ပြီး ပြင်ဆင်မှု ပြင်ဆင်ရန် ပြင်ဆင်ရေး ပြင်ဆင်သူက ပြင်နိုင် ပြင်နိုင်သည် ပြင်ပ ပြင်ပမှ
ပြင်ပါ ပြင်ဖို့ ပြင်ရန် ပြည့်နေသည် ပြည့်လာသည် ပြတ်သွားသည် ပြထားပါတယ် ပြထားသည် ပြနိုင်သည် ပြနေသည် ပြနေသော ပြန်စရန် ပြန်စသည် ပြန်တင်ပါ ပြန်ထည့်ပါ ပြန်ထည့်ရန်
ပြန်ထည့်သည် ပြန်ထားသည် ပြန်ပိတ် ပြန်ပြင် ပြန်ပြရန် ပြန်ပြသည် ပြန်ဖြစ်မည် ပြန်ဖြေချက် ပြန်ဖြေရန် ပြန်ဖွင့်ပါ ပြန်ဖွင့်သည် ပြန်ယူခဲ့သည် ပြန်ယူပါ ပြန်ယူပေးသည်
ပြန်ယူပြီး ပြန်ယူရန် ပြန်ယူသည် ပြန်ရသည် ပြန်ရောက်ပြီ ပြန်ရွေးပါ ပြန်လည် ပြန်လာပါ ပြန်လာပြီး ပြန်လုပ်ပါ ပြန်လုပ်ရန် ပြန်ဝင်ပါ ပြန်ဝင်ရန် ပြန်သွားပါ ပြန်သွားပြီး
ပြန်သွားမည် ပြန်သွားရန် ပြန်သွားသည် ပြပါ ပြပါတယ် ပြပါမည် ပြပေးဖို့ ပြပြီး ပြမည့် ပြမည် ပြရန် ပြလိုသည် ပြသည် ပြသထားပါတယ် ပြသပါတယ် ပြသော ပြီးစီးပြီး ပြီးဆုံးပြီ
ပြီးဆုံးမည် ပြီးဆုံးရန် ပြီးဆုံးသည် ပြီးဆုံးသော ပြီးတော့ ပြီးနောက် ပြီးပါပြီ ပြီးပြီ ပြီးပြီဟု ပြီးမည် ပြီးမှ ပြီးရင် ပြီးလျှင် ပြီးသည့်အခါ ပြီးသည်အထိ ပြီးသော
ပြုလုပ် ပြုလုပ်ခြင်း ပြုလုပ်နေသည် ပြုလုပ်ပါ ပြုလုပ်ပြီး ပြုလုပ်မည် ပြုလုပ်ရန် ပြုလုပ်သည့် ပြုလုပ်သည် ပြုလုပ်သလို ပြုလုပ်သူ ပြုလုပ်သူကို ပြုလုပ်သော ပြောခဲ့သည်
ပြောင်း ပြောင်းခြင်း ပြောင်းခွင့် ပြောင်းနေသည် ပြောင်းပါ ပြောင်းပြီး ပြောင်းမည် ပြောင်းရန် ပြောင်းလဲ ပြောင်းလဲမှု ပြောင်းလဲသည် ပြောင်းလျှင် ပြောင်းသည်
ပြောထားပြီး ပြောထားသည် ပြောနိုင်သည် ပြောပါ ပြောပုံ ပြောပုံကို ပြောပုံနှင့် ပြောပြပါ ပြောပြမည် ပြောပြသည် ပြောပြီး ပြောမည့်အစား ပြောမည် ပြောရန် ပြောရမည့် ပြောရမည်
ပြောသင့်သည့် ပြောသည့် ပြောသည့်နေရာ ပြောသည် ပြောသည်ကို ပြောသည်နှင့် ပြောသော ပြဿနာ ပွင့်မည် ပွင့်လာပြီး ပွင့်လာမည် ဖတ် ဖတ်စရာ ဖတ်နိုင်သည် ဖတ်နိုင်သော ဖတ်နေသည်
ဖတ်ပါ ဖတ်ပြီး ဖတ်မည် ဖတ်ရန် ဖတ်ရန်နှင့် ဖတ်သည် ဖတ်သူများ ဖတ်သော ဖန်တီးရန် ဖန်တီးသည် ဖယ်ထုတ်သည် ဖယ်ပေးမည် ဖယ်ပြီးပါပြီ ဖယ်ရန် ဖယ်ရှားပါ ဖယ်ရှားပြီး ဖယ်ရှားမည်
ဖယ်ရှားမလား ဖယ်ရှားရန် ဖယ်ရှားသည် ဖယ်သည် ဖယ်သိမ်းရန် ဖိတ်ခေါ်ပါ ဖိတ်ခေါ်ရန် ဖိတ်စာ ဖိတ်စာက ဖိတ်စာကို ဖိတ်စာဖြင့် ဖိထားပါ ဖိုင် ဖိုင်ကို ဖိုင်တွဲ ဖိုင်တွဲကို
ဖိုင်ထဲတွင် ဖိုင်များ ဖိုင်များကို ဖိုင်များသည် ဖိုင်အချို့ ဖိုင်အဖြစ် ဖုန်း ဖုန်းက ဖုန်းကို ဖုန်းကိုပင် ဖုန်းတစ်လုံး ဖုန်းတွင် ဖုန်းထဲတွင် ဖုန်းနှင့် ဖုန်းများ
ဖုန်းများကို ဖုန်းများသည် ဖုန်းမှ ဖုန်းရှိပြီး ဖုန်းသည် ဖုန်းအသစ် ဖုန်းအသစ်က ဖုန်းအသစ်သည် ဖုန်းအဟောင်း ဖော်ပြချက် ဖော်ပြထားသည် ဖော်ပြပါ ဖော်ပြပြီး ဖော်ပြသည်
ဖျက်ခြင်း ဖျက်နိုင်သည် ဖျက်ပါ ဖျက်မထားပါ ဖျက်မလား ဖျက်ရန် ဖျက်လိုက်သည် ဖျက်သည် ဖျောက်သည် ဖြင့် ဖြစ် ဖြစ်ကြောင်း ဖြစ်ခဲ့သော ဖြစ်စေရန် ဖြစ်စေသည် ဖြစ်တော်မူ
ဖြစ်နိုင်သည် ဖြစ်နေသည် ဖြစ်ပါတယ် ဖြစ်ပြီး ဖြစ်မည့် ဖြစ်မည် ဖြစ်ရပ်များ ဖြစ်ရမည် ဖြစ်လာပုံကို ဖြစ်လာမည် ဖြစ်လာမည်ကို ဖြစ်လာသည် ဖြစ်သည် ဖြစ်သည်ကို ဖြစ်သည်နှင့်
ဖြစ်သည်အထိ ဖြစ်သနည်း ဖြည့်ပါ ဖြည့်ရန် ဖြုတ်ရန် ဖြေကြားသည် ဖြေခဲ့သည် ဖြေပါ ဖြေပြီး ဖြေမည့် ဖြေရန် ဖြေရမည့် ဖြေရမည် ဖြေသည် ဖွက်ထားသည် ဖွက်ရန် ဖွက်သည် ဖွင့်
ဖွင့်ခဲ့သည် ဖွင့်ထား ဖွင့်ထားစဉ် ဖွင့်ထားပါ ဖွင့်ထားပြီး ဖွင့်ထားမည် ဖွင့်ထားသည် ဖွင့်ထားသော ဖွင့်နေစဉ် ဖွင့်နေဆဲ ဖွင့်နေသည် ဖွင့်နေသော ဖွင့်ပါ ဖွင့်ပါမည်
ဖွင့်ပေးရန် ဖွင့်ပေးသည် ဖွင့်ပြသည် ဖွင့်ပြီး ဖွင့်ဖို့ ဖွင့်မည့် ဖွင့်မည် ဖွင့်မထားပါ ဖွင့်ရန် ဖွင့်လျှင် ဖွင့်သည် ဖွဲ့စည်းရန် ဖွဲ့ရန် ဗလာ ဗားရှင်း ဗားရှင်းက
ဗားရှင်းကို ဗားရှင်းများ ဗားရှင်းမှ ဗားရှင်းသည် ဗားရှင်းအသစ် ဗီဒီယို ဗီဒီယိုက ဗီဒီယိုကို ဗီဒီယိုများ ဗီဒီယိုမှာ ဘက်ထရီ ဘက်သို့ ဘင်္ဂါလီ ဘယ် ဘယ်တော့မှ ဘယ်နေရာမှာ
ဘယ်လို ဘယ်လောက် ဘယ်လောက်အထိ ဘယ်သူက ဘယ်သူ့ကို ဘယ်သူ့ကိုမှ ဘရောက်ဇာ ဘရောက်ဇာကို ဘရောက်ဇာတွင် ဘာက ဘာကို ဘာကိုမှ ဘာကြောင့် ဘာတွေ ဘာမျှ ဘာမျှမရှိ ဘာမှ ဘာရှိသည်ကို
ဘာလဲ ဘာသာ ဘာသာစကား ဘာသာစကားက ဘာသာစကားကို ဘာသာစကားတွေ ဘာသာစကားများ ဘာသာစကားမျှ ဘာသာစကားမှ ဘာသာစကားသည် ဘာသာစကားအသစ် ဘာသာပြန် ဘာသာပြန်ဖို့ ဘာသာပြန်မလဲ ဘာသာပြန်ရန်
ဘာသာပြန်သည့် ဘာသာပြန်သည် ဘာသာပြန်သူ ဘာသာပြန်သူက ဘာသာဖြင့် ဘာဟု ဘာအတွက်လဲ ဘားက ဘေးတွင် ဘေးဖယ်ထားမည် ဘေးဖယ်ထားရန် ဘေးဖယ်ထားသည် မက်ဆေ့ချ် မကြာခဏ မကြာသေးမီ
မကြာသေးမီက မကြားနိုင်ပါ မချိတ်ထားပါ မချိတ်ဘဲ မခြစ်လျှင် မင်္ဂလာပါ မစတင်ပါက မစရသေး မည်မျှ မည်သည့် မည်သည့်အခါ မည်သည့်အတွက် မည်သို့ မည်သူ မည်သူထံမှ မည်သူနှင့်
မည်သူမဆို မည်သူမျှ မည်သူ့ကို မည်သူ့ကိုမျှ မည်သူ့အတွက် မတိုင်မီ မတုံ့ပြန်ပါ မတူပါ မတူသော မတောင်းဆိုဘဲ မတွေ့ပါ မတွေ့ပါက မတွေ့ဘူးလား မထည့်ခဲ့ပါ မထည့်ပါ မထည့်ဘဲ
မထည့်မီ မထည့်လည်း မထားမီ မထုတ်ဝေခင် မထုတ်ဝေပါ မနက်ဖြန် မနေ့က မပါပါ မပါဘဲ မပါဝင်ပါ မပါသော မပါသေးပါ မပို့နိုင်ပါ မပို့ပါ မပေးပါ မပေးရသေးပါ မပျောက်ပါ မပြနိုင်ပါ
မပြပါ မပြီးစေပါ မပြီးဆုံးပါ မပြီးမချင်း မပြီးသေးပါ မပြီးသေးဟု မပြုရ မပြုလုပ်ပါ မပြောင်းပါ မပြောင်းဘဲ မပြောင်းလဲဘဲ မပြောပါ မပြောသေးပါ မပွင့်ပါ မဖတ်နိုင်ပါ
မဖယ်ရှားပါ မဖော်ပြထားပါ မဖျက်ပါ မဖျက်ရသေးပါ မဖြစ်မနေ မဖြစ်သေးပါ မဖြေပါ မဖြေမနေရ မဖြေရသေး မဖြေရသေးပါ မဖြေရသေးသော မဖြေသည်ကို မဖွင့်ရသေးပါ မမ်မိုရီကတ် မမြင်ရပါ
မမှန်ကန်ပါ မမှန်ပါ မရတော့ပါ မရနိုင်ပါက မရပါ မရသေးပါ မရောက်ပါ မရောက်သေးပါ မရောက်သေးသည် မရောက်သေးသော မရေးရသေးပါ မရွေးပါနှင့် မရွေးရသေးပါ မရှိ မရှိစဉ် မရှိစဉ်သာ
မရှိတော့ပါ မရှိပါ မရှိဘူးလား မရှိဘဲ မရှိလျှင် မရှိသဖြင့် မရှိသူ မရှိသူကို မရှိသော မရှိသော်လည်း မရှိသေး မရှိသေးပါ မရှိသေးသော မလိုပါ မလိုပါဘူး မလုပ်နိုင်ပါ မလုပ်ပါ
မလုပ်မချင်း မလုပ်ရသေးပါ မလုပ်ရသေးဘဲ မလုံလောက်ပါ မလှုပ်ရှား မဝင်ပါ မသက်ဆိုင်ပါ မသတ်မှတ်ရသေး မသိပါ မသိမ်းတော့ပါ မသိမ်းထားပါ မသိမ်းပါ မသိမ်းရသေးပါ မသုံးပါ မသုံးသော
မသုံးသေးပါ မဟုတ် မဟုတ်ပါ မဟုတ်ပါဘူး မဟုတ်ဘူးလား မဟုတ်ဘဲ မဟုတ်လျှင် မအောင်ပါ မာတိကာ မာတိကာရှိ မိတ္တူ မိတ္တူကို မိတ္တူတစ်ခု မိတ္တူအသေး မိနစ် မိနစ်က မိနစ်ကြာ မီဒီယာ
မီးခိုးရောင် မူကြမ်း မူကြမ်းကို မူကြမ်းများ မူပိုင်ခွင့် မူရင်း မူရင်းကို မူရင်းနှင့် မူလအတိုင်း မူဝါဒ မေ့နေခြင်း မေ့ပြီး မေးခွန်း မေးခွန်းကို မေးခွန်းများ
မေးခွန်းအစု မေးနိုင်သည် မေးပါ မေးပြီးနောက် မေးပြီးမှ မေးမည် မေးရန် မေးလျှင် မေးသည် မဲများ မျက်နှာပြင် မျဉ်းပြတ် များ များလွန်းသည် များသည် မျိုးဖြင့် မျှဝေ
မျှဝေခဲ့သည် မျှဝေခြင်း မျှဝေထားသည် မျှဝေထားသော မျှဝေနေသည် မျှဝေပါ မျှဝေမည် မျှဝေမှု မျှဝေရန် မျှဝေလျှင် မျှဝေသည့် မျှဝေသည် မျှဝေသည်ကို မျှဝေသော မြင်နိုင်သည်
မြင်ရပါတယ် မြင်ရပြီး မြင်ရဖို့ မြင်ရမည့် မြင်ရမည် မြင်ရမှာ မြင်ရသည့် မြင်ရသည် မြန်မာ မြေပုံ မြေပုံက မြေပုံကို မြေပုံနှင့် မြေပုံမှ မြေပုံသို့ မှ မှစ မှတ်
မှတ်ကျော် မှတ်ချက် မှတ်ချက်ကွက် မှတ်စု မှတ်စုကို မှတ်စုတစ်ခု မှတ်စုနှင့် မှတ်စုများ မှတ်စုအတွက် မှတ်စုအဖြစ် မှတ်တမ်း မှတ်တမ်းတင် မှတ်တမ်းတွင် မှတ်တမ်းထဲ
မှတ်တမ်းမှ မှတ်တိုင် မှတ်ထားသည် မှတ်မထားပါ မှတ်သည် မှာ မှားနေသည် မှားသွားသည် ယခင် ယခင်က ယခင်အဆင့်က ယခင်အတိုင်း ယခု ယခုမှစ ယခုရှိသော ယခုလေးတင် ယခုအတိုင်း ယခုအတွက်
ယခုအထိ ယင်း ယင်းအစား ယဉ်ကျေးမှု ယနေ့ ယူဆောင်ပါ ယူဆောင်ရန် ယူနေသည် ယူပါ ယူမည် ယူမည်ကို ယူရန် ယူရသည် ယူလာရန် ယူလာသည် ရ ရက် ရက်က ရက်ကျော် ရက်စွဲကို ရက်စွဲနှင့်
ရက်အကြာတွင် ရက်အတွင်း ရနိုင်သည် ရပါတယ် ရပါမယ် ရပါသည် ရပ်ထားသည် ရပ်ပါ ရပ်ပြီး ရပ်မည် ရပ်ရန် ရပ်ရွာ ရပ်ရွာလူထု ရပ်လိုက်သည် ရပ်သည် ရပ်သွားသည် ရမည့် ရမည် ရယူခြင်း
ရယူခွင့် ရယူထားသည် ရယူနေသည် ရယူရန် ရယူသုံး ရယူသုံးခြင်း ရယူသုံးနေသည် ရယူသုံးနေသော ရယူသုံးပါ ရယူသုံးပြီး ရယူသုံးမည် ရယူသုံးရန် ရယူသုံးသည် ရရန် ရရှိခဲ့သော
ရရှိပြီးသော ရရှိမည် ရရှိသည် ရလဒ်ကို ရလာသည့်အခါ ရသည့်အခါ ရသည် ရသည်နှင့် ရသော ရိုက်ထည့်စရာ ရိုက်ထည့်ပါ ရိုက်ပါ ရိုက်ပြီး ရိုက်ရန် ရိုးရိုးတိမ် ရုပ်သိမ်းရန်
ရေတွက်ပြီး ရေတွက်သည် ရောက်ခဲ့သည် ရောက်နေပြီ ရောက်ပါပြီ ရောက်ပြီ ရောက်ပြီး ရောက်မည် ရောက်ရန် ရောက်လာနေသည် ရောက်လာမည် ရောက်သည့်အရာ ရောက်သည် ရောက်သည်အထိ
ရောက်သွားမည် ရောင်းရန် ရေးထားသည် ရေးထားသော ရေးနိုင်သည် ရေးပါ ရေးရန် ရေးသည် ရဲ့ ရွာ ရွေးခဲ့သည် ရွေးချယ်ပါ ရွေးချယ်မှု ရွေးချယ်သည် ရွေးစရာ ရွေးစရာများ ရွေးထားသည်
ရွေးထားသော ရွေးနိုင်သည် ရွေးပါ ရွေးပြီး ရွေးမည် ရွေးရန် ရွေးရမည် ရွေးသည် ရွေးသူများသာ ရွှေ့ ရွှေ့နေပါသည် ရွှေ့နေသည် ရွှေ့ပါ ရွှေ့ဖို့ ရွှေ့ရန် ရွှေ့သည် ရှင်းပြပါ
ရှင်းပြသည့် ရှင်းရန် ရှစ်ပတ် ရှည်လွန်းသည် ရှာခြင်းကို ရှာတွေ့ပါမည် ရှာတွေ့မည် ရှာတွေ့သည် ရှာနေသည် ရှာပါ ရှာပေးသည် ရှာပြီး ရှာဖွေမှုကို ရှာရန် ရှာသည် ရှိ ရှိစေရန်
ရှိနေစဉ် ရှိနေဆဲ ရှိနေပါတယ် ရှိနေပြီး ရှိနေမည် ရှိနေရင် ရှိနေသည် ရှိနေသရွေ့ ရှိနေသေးသော ရှိပါတယ် ရှိပါသလား ရှိပြီ ရှိပြီး ရှိပြီးသား ရှိမည် ရှိမရှိ ရှိမရှိကို
ရှိမရှိနှင့် ရှိလျှင် ရှိသင့်သနည်း ရှိသည့်နေရာ ရှိသည့်အခါ ရှိသည် ရှိသည်ကို ရှိသနည်း ရှိသူများ ရှိသူများသည် ရှိသော ရှိသော်လည်း ရှေ့ဆက်ရန် ရှေ့နောက် ရှေ့ရွှေ့ရန်
ရှေ့သို့ လ လကို လက်ကိုင်ကနေ လက်ခံခြင်း လက်ခံရန် လက်ခံရရှိသော လက်ခံသည် လက်ခံသည်အထိ လက်ထောက် လက်ထောက်က လက်ထောက်ကို လက်ထောက်သည် လက်ဖြင့် လက်မခံပါ လက်ရှိ လင့်ခ်
လင့်ခ်ကို လင့်ခ်ဖြင့် လင့်ခ်မှ လင့်ခ်သည် လင့်ခ်အဖြစ် လင့်ခ်အသစ် လည်နေသော လည်း လမ်းကြောင်း လမ်းညွှန် လမ်းညွှန်က လမ်းညွှန်ကို လမ်းညွှန်မှ လာနေပါသည် လာမည် လာသည်
လိင်ဆိုင်ရာ လိပ်စာ လိပ်စာကို လိပ်စာနှင့် လိပ်စာသို့ လို လိုင်စင် လိုင်စင်ကို လိုမည် လိုလျှင် လိုသည့်အခါ လိုသည် လိုသည်ဟု လိုသလောက် လိုအပ်ပါတယ် လိုအပ်လျှင်
လိုအပ်သည် လိုအပ်သော လုပ်ခဲ့သည် လုပ်ငန်းကို လုပ်စရာ လုပ်ဆောင်ပါ လုပ်တိုင်း လုပ်တဲ့အခါ လုပ်နိုင်သည် လုပ်နေရင်း လုပ်နေသော လုပ်ပါ လုပ်ပြီး လုပ်ရန် လုပ်ရမည့်
လုပ်ရမည့်အရာ လုပ်သင့်သည် လုပ်သည် လုပ်သော လုံခြုံစွာ လုံး လုံးပါ လုံးဝ လူ လူတစ်ဦး လူတစ်ဦးကို လူတိုင်း လူမည်မျှ လူများ လူများက လူများကို လူများနှင့် လူများသည်
လူသစ် လူသစ်ကို လူသစ်သည် လူသစ်အတွက် လေ့လာကြည့်ပါ လေ့လာခြင်း လေ့လာနေစဉ် လေ့လာမှု လေ့လာမှုကို လေ့လာရန် လေ့လာရေး လေ့လာရေးစာ လေး လျစ်လျူရှုပါ လွတ်နေသည် လွန်ခဲ့သော
လွှင့်ပစ်ရန် လှုပ်ရှားမှု ဝက်ဘ်ဆိုက် ဝင်ခွင့် ဝင်စာ ဝင်ပါ ဝင်ပြီးပါပြီ ဝင်မည် ဝင်သည် ဝဘ်ဆိုက် ဝေါဟာရ ဝေါဟာရကို ဝေါဟာရတစ်ခု ဝေါဟာရများ ဝေးရာတွင် ဝှက်ထားသည်
ဝှက်ရန် သက်ဆိုင်ရာ သက်ဆိုင်သည် သက်ဆိုင်သော သက်တမ်း သက်ရောက်သည် သင့် သင့်ကို သင့်ကိုယ်သင် သင့်ကုဒ်ကို သင့်စကားလုံး သင့်စကားဝှက် သင့်တွင် သင့်ထံ သင့်နာမည်
သင့်နောက် သင့်ပင်မ သင့်ပထမဆုံး သင့်ပုံကို သင့်ပုံစံကို သင့်ဖိုင် သင့်ဖုန်း သင့်ဗားရှင်း သင့်ဘာသာစကား သင့်မူကြမ်း သင့်မှတ်စု သင့်မှာ သင့်ရဲ့ သင့်အကောင့် သင့်အတွက်
သင့်အတွက်သာ သင့်အနီးရှိ သင့်အဖြေ သင့်အဖြေကို သင့်အဖွဲ့ သင့်အဖွဲ့က သင့်အဖွဲ့ကို သင့်အဖွဲ့ထဲ သင့်အဖွဲ့ထဲက သင့်အဖွဲ့ထံ သင့်အဖွဲ့သည် သင့်အမည် သင့်အမည်ကို သင့်အလုပ်
သင့်အလုပ်ကို သင့်အလုပ်သည် သင့်အသင်းသည် သင့်အသံကို သင့်အီးမေးလ် သင် သင်က သင်ခန်းစာ သင်နှင့် သင်ရွေးသော သင်သည် သင်ဟာ သည် သတိပေး သတိပေးချက် သတ်မှတ်ပါ သတ်မှတ်ပြီး
သတ်မှတ်ရန် သတ်မှတ်သည် သန့်စင်ပြီး သန့်စင်ရန် သမ္မာကျမ်းစာ သိစေရန် သိထားရန် သိဖို့ သိမ်း သိမ်းခဲ့သည် သိမ်းခဲ့သော သိမ်းထားပြီး သိမ်းထားမည် သိမ်းထားသည် သိမ်းထားသော
သိမ်းနေစဉ် သိမ်းနေသည် သိမ်းပါ သိမ်းပေးသည် သိမ်းပြီး သိမ်းဖို့ သိမ်းမည် သိမ်းရန် သိမ်းသည် သိသည် သိသော သို့ သို့မဟုတ် သို့သော် သိုးထိန်း သီချင်းများ သီးခြား သုံး
သုံးခုကို သုံးခဲ့သည် သုံးခဲ့သော သုံးချိန် သုံးစရာ သုံးထားသည် သုံးနိုင်သည် သုံးနေသည့် သုံးနေသည် သုံးနေသော သုံးပါ သုံးပါသည် သုံးပြီး သုံးပြီးသား သုံးမည် သုံးရန်
သုံးရမည်ကို သုံးသည့် သုံးသည် သုံးသပ်ချက် သုံးသပ်ခြင်း သုံးသပ်နေဆဲ သုံးသပ်ရန် သုံးသပ်ရေး သုံးသပ်သူ သုံးသော သူတို့ သူတို့က သူတို့ကို သူတို့ထံ သူတို့ထံမှ သူတို့ရဲ့
သူတို့သည် သူမက သူ့ရဲ့ သူ့အလိုလို သော့ သော့ကို သော့နှင့် သွင်းထားပြီး သွင်းပြီး သွင်းရန် သွားမည် သွားရန် သွားသည် ဟာ ဟိန္ဒီ ဟု ဟုတ် ဟုတ်ကဲ့ ဟုတ်မဟုတ် ဟူသော ဟောက်ဆာ
အကူအညီ အကူအညီဖြင့် အကောင့် အကောင့်ကို အကောင့်မှ အကောင့်ဝင် အကောင့်ဝင်ပါ အကောင့်အသစ် အကောင်းဆုံး အက်ပ် အက်ပ်က အက်ပ်ကို အက်ပ်တို့သည် အက်ပ်တွင် အက်ပ်ထဲတွင်
အက်ပ်ထဲသို့ အက်ပ်နှင့် အက်ပ်ဖြင့် အက်ပ်ဖြစ်သော အက်ပ်မှ အက်ပ်သည် အက်ပ်သို့ အကျုံးဝင်မှု အကြမ်းဖက်မှု အကြိမ်ကြိမ် အကြီးအကဲ အကြောင်း အကြောင်းရင်း အကြောင်းအရာ
အကြံပြုချက် အကြံပြုခြင်း အကြံပြုပါ အကြံပြုမည် အကြံပြုရန် အကြံပြုသည် အကွက် အကွက်ကို အကွက်တစ်ခု အကွက်ထဲ အကွက်များ အကွက်များကို အကွက်သည် အခန်း အခန်းကဏ္ဍ
အခန်းကဏ္ဍကို အခန်းကဏ္ဍသည် အခန်းကို အခန်းကြီး အခန်းကြီးကို အခန်းငယ် အခန်းငယ်ကို အခန်းငယ်များ အခန်းအလိုက် အခမဲ့ အခိုးခံရသည် အခု အခုဆိုရင် အခေါင်းပွ အချက်
အချင်းချင်း အချိန် အချိန်ကို အချိန်မရွေး အချိန်မီ အချိန်မှတ် အချိန်မှန် အချိန်အလိုက် အချို့ အချို့ကို အချို့ကိုသာ အချို့သည် အချို့သာ အခြား အခြားစက်တွင်
အခြားတစ်ခု အခြားတဘ်တွင် အခြားပုံစံ အခြားဖုန်းက အခြားသူ အခြားသူက အခြားသူထံ အခြားသူများ အခြားအရာ အခြားအရာများ အခြားအရာလား အခြေခံသည့် အခြေအနေ အခြေအနေကို အင်တာနက်
အင်တာနက်မှ အင်္ဂလိပ် အင်္ဂလိပ်လို အစ အစကတည်းက အစကို အစက် အစက်က အစက်လေးက အစဉ် အစဉ်လိုက် အစမိတ္တူ အစမိတ္တူကို အစမှ အစား အစားထိုးမည် အစားထိုးသည် အစိတ်အပိုင်း
အစိမ်းရောင် အစိမ်းရောင်က အစီရင်ခံစာ အစီအစဉ် အစီအစဉ်နဲ့ အစု အဆက် အဆင့် အဆင့်ကို အဆင့်စဉ် အဆင့်စဉ်တွင် အဆင့်စဉ်များ အဆင့်စဉ်ရှိ အဆင့်တစ်ခု အဆင့်တစ်ဆင့် အဆင့်တိုင်း
အဆင့်များ အဆင့်များက အဆင့်များကို အဆင့်များသည် အဆင်ပြေသည် အဆင်သင့် အဆုံးကို အဆုံးတွင် အဆုံးသတ်ပြီး အညွှန်း အတည်ပြုခြင်း အတည်ပြုပါ အတည်ပြုရန် အတည်ပြုသည် အတို
အတိုင်ပင်ခံ အတိုင်း အတူတကွ အတူတူ အတူရှိစဉ် အတွက် အတွက်လည်း အတွင်း အထက်ပါ အထိ အထိသာ အထောက်အကူ အထဲတွင် အထွေထွေ အဓိက အဓိကစကားလုံး အဓိပ္ပာယ် အဓိပ္ပာယ်ကို အနက်
အနည်းငယ် အနည်းဆုံး အနီရောင် အနီးစပ်ဆုံး အနီးတွင် အနီးရှိ အနီးအနား အနေနဲ့ အပတ် အပတ်အလိုက် အပိုင်း အပိုင်းက အပိုင်းကို အပိုင်းငယ် အပိုင်းတစ်ခု အပိုင်းဖြင့်
အပိုင်းများ အပိုင်းလိုက် အပိုင်းအသစ် အပေါ် အပေါ်တွင် အပေါ်ရှိ အပေါ်သို့ အပ်ဒိတ် အပ်ဒိတ်များ အပ်လုဒ် အပ်လုဒ်များ အပြင်က အပြည့် အပြည့်အစုံ အပြာရောင် အပြီးသတ်ပြီး
အပြီးသတ်ရန် အပြီးသတ်သည် အဖျော့ဆုံး အဖြစ် အဖြေ အဖြေကို အဖြေများ အဖွဲ့ အဖွဲ့က အဖွဲ့ကို အဖွဲ့တစ်ဖွဲ့ အဖွဲ့တွင် အဖွဲ့ထဲ အဖွဲ့ထဲက အဖွဲ့ထဲတွင် အဖွဲ့ထဲမှ အဖွဲ့ဖော်
အဖွဲ့ဖော်က အဖွဲ့ဖော်ကို အဖွဲ့များကို အဖွဲ့များသည် အဖွဲ့ဝင် အဖွဲ့ဝင်များ အဖွဲ့သည် အဖွဲ့သို့ အဖွဲ့အစည်း အဖွဲ့အစည်းက အဖွဲ့အစည်းမှ အဖွဲ့အတွက် အဘယ်ကြောင့် အဘိဓာန်
အမည် အမည်ကို အမည်တစ်ခု အမည်တွင် အမည်နှင့် အမည်ပေးပါ အမည်ပေးပြီး အမည်ပေးရန် အမည်ဖြင့် အမည်များ အမည်များက အမည်များကို အမည်သာ အမည်အသစ် အမည်အသစ်ကို အမ်ဟာရစ်
အများဆုံး အများပိုင် အများမြင် အများသို့ အများအပြား အမျိုးအစား အမြန်ဆုံး အမြန်နှုန်း အမြဲ အမြဲတမ်း အမှတ်အသား အမှတ်အသားကို အမှတ်အသားသည် အမှန်ခြစ် အမှန်ခြစ်က
အမှန်ခြစ်ကို အမှန်ခြစ်ပါ အမှား အယူခံရလျှင် အယူခံရသည် အရင့်ဆုံး အရင် အရင်ကြည့်ပါ အရင်ဆုံး အရင်ထည့်ပါ အရင်ဖွင့်ပါ အရင်အတိုင်း အရန်မိတ္တူ အရန်သိမ်းစရာ အရာ အရာတွေ
အရာတွေကို အရာများ အရာများကို အရာများကိုသာ အရာအားလုံး အရေအတွက် အရေအတွက်ကို အရေးကြီးသော အရွယ်အစားကို အရွယ်အပြည့် အလားတူ အလိုက် အလိုအလျောက် အလုပ် အလုပ်ကို
အလုပ်နှင့် အလုပ်များ အလုပ်များကို အလုပ်လုပ်ပုံ အလုပ်လုပ်ရန် အလုပ်လုပ်သည် အလုပ်သည် အလုပ်အသစ် အလံကို အသင့် အသင့်ပြင်ရန် အသင့်ဖြစ်ပြီ အသင်း အသင်းက အသင်းကို အသင်းထံ
အသစ် အသစ်ကို အသစ်ဆုံး အသစ်တစ်ခု အသစ်များ အသစ်များကို အသစ်ရှိသည် အသိပေးသည် အသိမပေးပါ အသုံးပြုမှု အသုံးပြုသည် အသုံးဝင်သည် အသေးစိတ် အသေးစိတ်ကို အသံ အသံကို
အသံနှင့်အတူ အသံပါသော အသံဖိုင် အသံဖိုင်များ အသံဖြင့် အသံမသွင်းခင် အသံမသွင်းမီ အသံများ အသံများကို အသံများသည် အသံမှတ်စု အသံသည် အသံသာ အသံသွင်း အသံသွင်းချက်
အသံသွင်းနေဆဲ အသံသွင်းပါ အသံသွင်းပြီး အသံသွင်းဖို့ အသံသွင်းမည့် အသံသွင်းမည် အသံသွင်းရန် အသံသွင်းသည် အသံအပိုင်း အသံအသစ် အသံအသစ်ပါ အဟောင်း အာရဗီ အားလုံး အားလုံးကို
အားလုံးအတွက် အီးမေးလ် အီးမေးလ်ကို အုပ်စု အုပ်စုက အုပ်စုကို အုပ်စုတစ်စု အုပ်စုထဲ အုပ်စုများ အုပ်စုအသစ် အောက်က အောက်ခြေက အောက်ခြေမှာ အောက်တွင် အောက်မှာ အောက်ရှိ
အောက်သို့ အောင်ရမည့် အောင်ရမည် အော့ဖ်လိုင်း အဲဒါ အဲဒါက အဲဒါကို အဲဒီ အဲဒီမှာ အဲဒီအစား အွန်လိုင်း အွန်လိုင်းမှ ဤ ဤကာလ ဤကာလတွင် ဤကာလအတွင်း ဤကုဒ် ဤကုဒ်ကို ဤကုဒ်ဆီ
ဤကုဒ်ဖြင့် ဤကုဒ်သည် ဤကော်လံကို ဤကဲ့သို့ ဤကျမ်းစောင် ဤကျမ်းပိုဒ် ဤစကားများသည် ဤစကားလုံး ဤစကားလုံးကို ဤစက် ဤစက်က ဤစက်ကို ဤစက်တွင် ဤစက်ပေါ်တွင် ဤစက်ပေါ်ရှိ
ဤစက်ပေါ်သို့ ဤစက်မှ ဤစက်သည် ဤစက်သို့ ဤစစ်ဆေးခြင်း ဤစာမျက်နှာမှ ဤစာရင်းကို ဤစာရင်းဇယား ဤတင်သွင်းမှု ဤတစ်ခုကို ဤတစ်ခုတွင် ဤတစ်ခုသည် ဤတစ်ခုအစား ဤတဘ်သို့ ဤတိုကင်ကို
ဤတွင် ဤနည်းကို ဤနည်းဖြင့် ဤနည်းလမ်းကို ဤနည်းအတိုင်း ဤနေရာကို ဤနေရာတွင် ဤနေရာမှ ဤနေရာရှိ ဤနေရာသို့ ဤနေရာအတွက် ဤပုံစံကို ဤပုံများကို ဤပြောနည်းကို ဤဖိတ်စာ
ဤဖိတ်စာကို ဤဖိုင် ဤဖိုင်ကို ဤဖိုင်တွဲကို ဤဖိုင်များ ဤဖုန်း ဤဖုန်းက ဤဖုန်းကို ဤဖုန်းတွင် ဤဖုန်းနှင့် ဤဖုန်းမှ ဤဖုန်းရှိ ဤဖုန်းသည် ဤဖုန်းသို့ ဤဗားရှင်း
ဤဗားရှင်းကို ဤဗားရှင်းမှ ဤဘာသာစကား ဤဘာသာစကားက ဤဘာသာစကားကို ဤဘာသာစကားရှိ ဤဘာသာစကားသာ ဤမိတ္တူလည်း ဤမူကြမ်းကို ဤမူရင်းတွင် ဤမေးခွန်း ဤမေးခွန်းကို ဤမျက်နှာပြင်
ဤမှတ်စု ဤမှတ်စုကို ဤရင်းမြစ်မှ ဤလ ဤလင့်ခ် ဤလင့်ခ်ကို ဤလင့်ခ်သည် ဤလတွင် ဤလမ်းညွှန် ဤလိပ်စာကို ဤလိပ်စာတွင် ဤလိပ်စာသည် ဤလိပ်စာသို့ ဤလိုင်စင်ကို ဤလူ ဤလူကို ဤသို့ ဤသူ
ဤသူသည် ဤအကောင့်ကို ဤအကောင့်တွင် ဤအကောင့်သည် ဤအက်ပ် ဤအက်ပ်သည် ဤအခန်းကဏ္ဍ ဤအခန်းကြီး ဤအခန်းငယ် ဤအခန်းငယ်ကို ဤအခန်းငယ်မှ ဤအချိန်တွင် ဤအဆင့် ဤအဆင့်က ဤအဆင့်ကို
ဤအဆင့်သည် ဤအဆင့်သို့ ဤအတွက် ဤအဓိက ဤအပိုင်း ဤအပိုင်းကို ဤအဖွဲ့ ဤအဖွဲ့အစည်း ဤအဖွဲ့အတွက် ဤအဘိဓာန်ကို ဤအမည်ကို ဤအမည်ဖြင့် ဤအမျိုးအစား ဤအရန်မိတ္တူ ဤအရာ ဤအရာကို
ဤအရာများကို ဤအရာသည် ဤအသံကို ဤအီးမေးလ်ကို ဤအုပ်စု ဤအုပ်စုထဲ ဤအုပ်စုရှိ ဥပမာ ဦးစွာ ဦးဆောင်ရန် ဦးအထိ
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['th'] from regexp_split_to_table(btrim($w$
กด กรอง กลับไปที่ กลุ่ม กลุ่มภาษา กลุ่มใหม่ กล่องข้อความ กล่องเน้น กับ กับคํานี้ การตรวจ การตั้งค่า การศึกษา การอัดเสียง การเชื่อมโยง การเล่าซ้ํา การแจ้งเตือน
การ์ด กู้คืน ก่อน ก่อนหน้า กําลังตรวจ กําลังตรวจสอบ กําลังทํา กําลังบันทึก กําลังมา กําลังรอ กําลังส่ง กําลังอัด กําลังอัปโหลด กําลังเปิด กําลังเพิ่ม กําลังเล่น
กําลังโหลด ขณะที่เปิด ขอ ขอคําเชิญใหม่ ของ ของคุณ ของภาษา ของเขา ขอบคุณ ขอรหัสใหม่ ขอเข้าร่วม ขอเมื่อ ขอแล้ว ขอโดย ขอให้ ขอให้คนในทีม ขอให้คุณช่วย ขอให้ตรวจ
ขอให้ทีม ขอให้แก้ไข ขั้น ขั้นตอน ขั้นที่ ขั้นบังคับ ขั้นแรก ขึ้นไป ข้อ ข้อความ ข้อมูลประกอบ ข้อมูลอัปเดต ข้ออ้างอิง ข้ามคําถามนี้ ข้ามไปแล้ว คงไว้ คน คนที่
คนในทีม คนใหม่ ครบแล้ว ครั้ง คลัง ความครอบคลุม ความคิดเห็น ความคืบหน้า ความหมาย ความเร็ว คัดลอก คัดลอกจาก คัดลอกแล้ว คัมภีร์ คีย์ คือข้อ คืออะไร คุณ คุณขอให้
คุณบอกเหตุผล คุณลองใช้ได้ คุณเป็น คู่มือ คู่มือศึกษา ค้นหาคํา ค้นหาคําสําคัญ ค้นหาภาษา ค้นหาส่วน คํา คําขอ คําของคุณ คําของเขา คําตอบ คําตอบกลับ คําตอบของคุณ
คําตอบของเขา คําถาม คําถามถัดไป คําถามที่ คําภาษา คําสําคัญ คําสําคัญของ คําอธิบาย คําอื่นๆ คําใหม่ งานของคุณจาก งานของฉัน งานจะทําต่อ จดชื่อนี้ไว้ จนถึง
จะถามก่อน จะถูกซ่อน จะเปลี่ยน จะเห็นรายงาน จะเห็นในหน้า จะแปลอะไร จะแสดงวิธีทํา จะได้ยิน จัดการ จาก จากนั้น จากนั้นแตะ จากน้อยไปมาก จากมากไปน้อย จากแผน จางที่สุด
จุด จําเป็น ฉบับ ฉบับก่อนหน้า ฉบับต่างๆ ฉบับที่ ฉบับที่อัด ฉบับร่าง ฉบับหนึ่ง ฉบับใหม่ ฉัน ชั่วคราว ชิ้น ชื่อ ชื่อกลุ่ม ชื่อของคุณ ชื่อภาษา ชื่อเรื่อง ชื่อเล่ม
ชุด ชุดคําถาม ชุมชน ช่วง ช่วงที่ ช่วย ช่วยดูแลทีม ช่องข้อมูล ช้ากว่าแผน ซิงค์ตอนนี้ ซ่อน ซ่อนที่นี่ ณ ดัดแปลง ดาวน์โหลด ดี ดีแล้ว ดูดีแล้ว ดูตัวอย่าง ด้วย
ด้านล่าง ตรง ตรวจ ตรวจกับชุมชน ตรวจงาน ตรวจฉบับที่ ตรวจรหัส ตอน ตอนต่างๆ ตอนที่ ตอนนี้ ตอนใน ตอบ ตอบกลับ ตอบคําถาม ตอบแล้ว ตัดสิน ตัวช่วย ตัวหนา ตัวอย่าง
ตัวอักษร ตัวเลข ตัวเลือก ตั้งค่าภาษา ตั้งชื่อ ตั้งรหัสผ่าน ตั้งแต่ ตากาล็อก ตามชื่อ ตามบท ตามภาษา ตามแผน ติดตั้ง ติดตาม ติดต่อ ต่อ ต่อไป ต้องดูแล ต้องผ่าน
ต้องมีบริการ ต้องแก้ไข ต้องใช้ ตําแหน่ง ถอนคําขอ ถัดไป ถามอีกครั้ง ถาวรแล้ว ถึง ถูกปฏิเสธ ถ้าปุ่ม ถ้ามี ถ้าไม่ติ๊ก ถ้าไม่มี ถ้าไม่เริ่ม ทันที ทั้ง ทั้งตอน
ทั้งหมด ทั้งเล่ม ทาง ทีม ทีมจะฟังได้ ทีละข้อ ทีละเล่ม ที่ ที่ขั้น ที่ข้อ ที่ทั้งตอน ที่ที่ใช้ ที่นี่ ที่ปรึกษา ที่อยู่ใกล้ๆ ที่ไหน ทุกขั้นตอน ทุกตอน ทุกภาษา ทํา
ทําขั้น ทําความสะอาด ทํางานต่อ ทํางานอย่างไร ทําจาก ทําจากฉบับที่ ทําซ้ํา ทําเสร็จโดย ทําเอง ทําโดยใช้ ทําให้ ทําไปแล้ว นาที นาทีที่แล้ว นาฬิกา นี่คือ นํา
นํากลับมา นําคําถามออก นําคํานี้ออก นําออก นําเข้าจาก บท บทก่อนหน้า บทความ บทถัดไป บทที่ บทนํา บทบาท บทบาทใหม่ บทเรียน บนแผนที่แล้ว บนโทรศัพท์ บล็อก บอกเหตุผล
บันทึก บันทึกคีย์ บันทึกประเทศ บันทึกเมื่อ บันทึกแล้ว ปกติ ปฏิเสธ ปฏิเสธแล้ว ประวัติ ประเทศ ประเภท ประเภทใหม่ ปัจจุบันของ ปิด ปิดรายงาน ปิดวิธีใช้ ปิดหน้านี้
ปิดอยู่ ปุ่ม ผู้คน ผู้ตรวจ ผู้ฟัง ผู้แปล ผู้แปลอีกคน ผ่าน ผ่านแล้ว พ พจนานุกรม พม่า พระคัมภีร์ พร้อมเผยแพร่ พร้อมแล้ว พิมพ์ พิมพ์ที่นี่ พูด พูดคํานี้ พูดทีละช่วง
พูดว่าภาษา พูดออกเสียง พูดเป็นภาษา พูดแล้ว ฟัง ฟังฉบับที่ ภาษา ภาษาต่างๆ ภาษานี้ ภาษาอื่น ภาษาอื่นๆ ภาษาใน ภาษาในกลุ่ม ภาษาใหม่ มอบหมายงาน มาที่แท็บนี้ มี
มีของใหม่ที่ มีหมายเหตุ มีเวลาของข้อ มีให้ มีไว้ทําอะไร ยกเลิกกลุ่ม ยังไม่กําหนด ยังไม่มี ยังไม่มีข้อ ยังไม่มีคํา ยังไม่มีตอน ยังไม่มีภาษา ยังไม่มีอะไร
ยังไม่มีเล่ม ยังไม่เริ่ม ยังไม่ได้ตอบ ยังไม่ได้ทํา ยังไม่ได้ส่ง ยังไม่ได้อัด ยินดีต้อนรับ ยืนยัน ย้อนกลับ ย้าย ย้ายขึ้น ย้ายลง รวม รวมกับตอนที่ รหัส รหัสผ่าน
รหัสผ่านใหม่ รอ รอการแบ่ง รอขั้นบังคับ รอสักครู่ รอหนึ่งนาที รอเริ่ม ระดับ ระบบเลขข้อ รับ รับอัปเดต รับแล้ว รายการ รายงาน รายงานแล้ว รายละเอียด รายวัน รายสัปดาห์
รีเฟรช รูป รูปภาพ ลงบันทึกโดย ลบ ลบช่วงที่ ลบช่วงนี้ ลบบัญชี ลองอีกครั้ง ลิงก์ ลิงก์ไป ลิงก์ไปที่ ลืมรหัสผ่าน ล็อกแล้ว ล่าสุด ล้างตัวกรอง ลําดับการตรวจ วัน
วันขึ้นไป วันที่ผ่านมา วันที่แล้ว วันนี้ วิดีโอ วิธีการ วิธีการทํางาน วิธีที่ วิธีใช้ วินาที ว่า ว่าง ศึกษา สดุดี สถานะ สมาชิก สร้าง สร้างบัญชี สร้างลิงก์
สร้างองค์กร สร้างเมื่อ สร้างเอง สร้างโทเค็น สลับองค์กร สวัสดี สวาฮีลี สาธารณสมบัติ สามใบว่า สิทธิ์ สีม่วง สีเขียว สุดท้าย สเปน สแกนรหัส ส่ง ส่งคําขอถึง ส่งด้วย
ส่งต่อ ส่งต่อแอป ส่งถึง ส่งรหัสใหม่ ส่งอีกครั้ง ส่งแล้ว ส่งให้ ส่งไฟล์แล้ว ส่วน ส่วนต่างๆ ส่วนที่ สํารวจ สําหรับ สําหรับคุณ หน้า หมดอายุ หมายเหตุ หมุดหมาย
หมู่บ้าน หยุด หยุดค้นหา หยุดชั่วคราว หยุดทํางาน หยุดแชร์แล้ว หยุดแล้ว หรือ หรือข้อความ หรือคนนอก หรือคัดลอก หรือนําออก หรือประเทศ หรือพิมพ์ หรือสร้างเอง หรือสาย
หรือเอาออก หรือแบ่งปัน หรือไม่ หรือไม่มีข้อ หลัก หัวข้อ หัวหน้าทีม หาภาษา หายไปแล้ว ห้ามขาย องค์กร องค์กรของคุณ อธิบาย อนุญาต อนุมัติ อภิธานศัพท์ อยู่ อยู่ที่ไหน
อยู่ผิดที่ อยู่แล้ว อยู่ใกล้ๆ อยู่ใน อย่างอื่น อย่างแรก อย่างไร อย่านําไปขาย ออก ออกจากระบบ ออกแล้ว ออกไหม ออฟไลน์ อังกฤษ อัด อัดช่วงที่ อัดเสียง อัดเสียงแล้ว
อัดแล้ว อัดโดย อัดใหม่ อัปเดต อัปโหลดแล้ว อัมฮาริก อาหรับ อินโดนีเซีย อีก อีกครั้ง อีเมล อื่นๆ อ่าน อําเภอ ฮินดี เกิดอะไรขึ้น เกี่ยวกับ เก็บ เก็บฉบับที่ เก็บถาวร
เก็บถาวรแล้ว เก็บไว้ เก็บไว้แล้ว เก่า เขาจะเห็นใน เขียน เขียนคู่มือ เขียนแบบนี้ เข้มที่สุด เข้า เข้าร่วม เข้าสู่ระบบ เครื่องต่างๆ เครื่องนี้ เครื่องหมาย เควสต์
เงียบ เงียบไป เงื่อนไขเดิม เชิญคน เชื่อม เชื่อมกับ เชื่อมต่อ เชื่อมต่อแอป เชื่อมแล้ว เช่น เดียว เดือน เตรียม เตรียมพร้อม เท่านั้น เนื้อหา เบงกาลี เปลี่ยน
เปลี่ยนชื่อ เปิด เปิดกล้อง เปิดการตรวจ เปิดการศึกษา เปิดคําสําคัญ เปิดฉบับนี้ เปิดดู เปิดตอน เปิดภาษา เปิดรายงาน เปิดรูปภาพ เปิดหน้า เปิดหรือปิด เปิดอยู่
เปิดเป็น เปิดแผนผัง เปิดแล้ว เป็น เป็นภาษา เผยแพร่ เผยแพร่เมื่อ เผยแพร่แล้ว เพราะ เพลง เพิ่ม เพิ่มขั้นตอน เพิ่มคํา เพิ่มคําถาม เพิ่มคําสําคัญ เพิ่มตัวช่วย
เพิ่มภาษา เพิ่มรูปภาพ เพิ่มอีก เพิ่มโน้ต เพิ่มโน้ตที่ เพื่อตรวจดู เพื่อตอบ เพื่อเก็บไว้ เพื่อเปลี่ยน เพื่อแก้ไข เพื่อใช้กับ เพื่อให้ เมฆเปล่า เมื่อ เมื่อสักครู่
เมื่อออนไลน์ เริ่ม เริ่มจาก เริ่มองค์กร เริ่มอัด เริ่มแชร์ เริ่มแล้ว เริ่มใหม่ เรียกว่า เรียงตาม เรื่อง เรื่องราว เรื่องเล่า เลิกติดตาม เลิกทํา เลิกทําแล้ว
เลิกทําไม่ได้ เลิกบล็อก เลิกเก็บ เลิกเก็บแล้ว เลิกแนะนํา เลือก เลือกข้อนี้ เลือกคํา เลือกตอน เลือกบทบาท เลือกภาษา เลือกเล่ม เลือกแล้ว เล่น เล่นเสียงของ เล่นโน้ต
เล่ม เว้นขั้น เว้นขั้นนี้ เว้นไว้ เสนอให้ เสร็จ เสร็จแล้ว เสียง เสียงที่อัด เสียงเดิม เหมือน เหลืออีก เอกสาร เอง เอา เฮาซา แก้ไข แก้ไขบัญชี แก้ไขเอกสาร แก้ไขแล้ว
แก้ไขได้ แชร์ต่อ แชร์ล่าสุด แชร์ไม่ได้ แตะ แตะที่นั่น แตะที่นี่ แตะธงบนโน้ต แตะภาษา แตะเพื่อปิด แตะเพื่อหยุด แตะเพื่อเปิด แตะเริ่ม แตะเสร็จ แตะแล้วพูด แทน แนวทาง
แนะนํา แบบของตัวเอง แบ่ง แบ่งเป็น แบ่งเล่ม แบ่งแบบอื่น แปล แปลย้อนกลับ แผน แผนงาน แผนที่ แผนผัง แผนผังตอน แม่กุญแจ แม่แบบ แม่แบบใหม่ และ และคนอื่นๆ และคําสําคัญ
และทั้งหมด และที่ไหน และประวัติ และอีก และอื่นๆ และเปิด และเพราะอะไร และเลือก และเหตุผล และโน้ตเสียง แล้ว แล้วกด แล้วเปิด แล้วเพิ่ม แล้วเลือก แล้วแตะ แสดง
แสดงทุกตอน แสดงทุกภาษา แสดงรหัส แสดงสิ่งที่ แหล่งที่มา โครงการ โครงร่าง โดย โดยให้เครดิต โทรศัพท์ของ โน้ต โน้ตของ โน้ตของคุณ โน้ตที่ โน้ตที่ข้อ โน้ตเสียง
โปรตุเกส โปร่ง โฟลเดอร์ ใครก็ใช้ ใครกําลังฟัง ใครบางคน ใช่ ใช่ไหม ใช้ ใช้กับที่ไหน ใช้คู่กับ ใช้คํานี้ ใช้งานอยู่ ใช้ที่นี่ ใช้ทําอะไร ใช้ล่าสุด ใช้อยู่
ใช้อันนี้ ใช้เลขข้อตาม ใช้เสียงเดิม ใช้โดย ใช้ใน ใต้ตอนใหม่ ใน ในชื่อของคุณ ในทุกภาษา ในภาษา ในเครื่องนี้ ในแอป ในไฟล์ ใหม่ ให้กลับมาที่ ให้ทีมใช้ ให้พร้อม
ให้เปิด ให้เสร็จ ให้แตะ ได้ ไทย ไฟล์ ไฟล์ที่นี่ ไม่ ไม่บังคับ ไม่พบใช่ไหม ไม่มี ไม่มีการตรวจ ไม่มีข้อความ ไม่มีคู่มือ ไม่มีตอน ไม่มีเสียง ไม่มีใช่ไหม ไม่มีไฟล์
ไม่รวม ไม่รับ ไม่เคย ไม่ใช่ ไม่ได้ ไม่ได้นําออก ไม่ได้บันทึก ไม่ได้รวมไว้ ไม่ได้ลบ ไม่ได้เพิ่ม ไม่ได้แนะนํา ไว้ ไว้ตามเดิม ไหม ไอคอนแอป ไอเดีย ๆ
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

insert into masked.known_words as k (word, langs)
  select distinct w, array['zh'] from regexp_split_to_table(btrim($w$
一个团队 一个模板 一个版本 一个问题 一位队友 一小时内有效 一联网你就会加入 上一章 上下拖动 上传 上传之前 上传状态 上找任何一个经段 上次共享 上次导入已停止 上移 下 下一个问题 下一步 下一章 下次这部手机联网时 下移 下载 下载会自动开始 下载安装文件 下载完成后 不 不会再问了 不会删除
不会删除任何内容 不会发布任何内容 不会记录你在哪里 不会通知对方 不做任何更改 不再保存 不勾选 不包括 不包括草稿 不可出售 不在本设备上 不在筛选范围内 不是 不是评判 不检查 不活跃 不用互联网 不确定 不联网也能用 不要出售它 不要分享修改过的版本 不要选择手机本身 不请任何人 不需要密码 不需要联网
不需要账号 不需要邮箱或密码 与 与上一时段相比 与上面一段相同 与之前一样 与你有关的事 与其他机构分享 与队友共享录音和更改 世界语言及其代码 丢弃这段录音 两周多以前录的 两者都显示 个 个关键词 个国家 个字 个字符 个文件 个文件中 个步骤 个段落 个段落合并 个活跃 个点 个版本 个百分点 个百分点以上
个经段 个经段中已有 个经段中有 个经段的指南 个角色 个词 个词条 个部分 个问题 中 中展示其内容 中有 中的 中的那个文件 中看到 中移除 中这个经段没有音频 为 为什么 举报 举报或屏蔽 举报这条备注 之前 之前的 之前的段落 之前的版本 之后 之后回来发布 也可以自己制作 也在使用 书卷 书卷名称 二维码邀请
人 人们在哪里说这种语言 人员 什么时候用 什么能帮助他们 什么都不用输入 仅在线播放 仅查看 今天 介绍 从 从本设备选择一张图片 从现在起 从语言中移除 从这一节开始播放 从这项检查中移除 他们会在 他们可以关注它 他们可以查看和复制 他们已加入 他们的回答 他们的说法 他们能听懂或看懂的圣经 他们要录什么 他加禄语
他连上互联网后 代码 以 以便离线使用 以免滞留在这里 以及 以及为什么 以及什么时候用 以及你的团队怎么说 以及原因 以及各自的进展 以及圣经音频 以及在等谁处理 以及推荐了哪些 以及每种语言用的是哪一种 以及谁有这个角色 以及里面要录的内容 以后打开这个备份时需要它 以后每次遇到这个词 以来 任何人都无法读取密钥
任何使用 任何审核人都可以检查 任何用途 份 份学习指南 份新的或更新的指南 会为你创建账号 会先询问 会听到 会和你的回答一起听到 会在 会把它加入这个语言群 会显示你接下来要做什么 会替换 会被隐藏 会请你允许 但不能做任何更改 但它不在媒体或词汇表中 但没有这些 但还不能共享 但还没说明有哪些文件 位听众 位成员
位数字 位置信息 位译者 位验证码 作为推荐 你 你上次导入后 你不是这个机构的成员 你们在一起时请点 你关闭的内容不再保留 你可以关闭这里 你可以删除 你可以离开此页面 你可以试一试 你在 你处于离线状态 你好 你对 你已加入 你所在机构的管理员和 你打开之前一直是关闭的 你是 你现在离线 你用 你的 你的下一个经段
你的内容的 你的反馈得到了回应 你的名字 你的回答 你的团队什么也看不到 你的团队会在这里听到 你的团队可以阅读 你的团队怎么说 你的团队看到的你的名字 你的团队都会听到 你的备注 你的录音 你的录音和更改还在这里 你的录音已被审核 你的机构 你的段落保持不变 你的登录已过期 你的草稿 你的说法 你的邀请已保存
你要说明原因 你说的话 你请求的事已经完成 你进来了 你选好的内容会保留 你随时可以重新登录 你需要 使用 使用了 使用条款和隐私政策 使用这个 使用这个许可协议 例如 依据 保存 保存后 保存国家 保存备份 保存好后显示勾 保存密钥 保存时显示转动的圆圈 保存角色 保持不变 保持原样 保持这个版本原样 保留 保留原录音
保留它是为了还能听 保留所有权利 保留现有密钥 修改 修改和分享它 做 做准备 做检查 停止 停止下载 停止关注 停止录音 停止查找 允许 允许他们关注更新 允许跳过锁定的检查 先听 先登录 先看这些 先询问 全部 全部内容模板 全部参考资料 全部审核流程 全部时间 公有领域 共 共享关键词 共享已停止 共享录音 关
关于 关注 关注它 关联 关联到 关键词 关闭 关闭举报 关闭帮助 关闭此页 关闭相机 关闭这里 其中 其中的语言 其他 其他人 其他人不能再关注它了 其他内容 其他情况 其他文件 其他检查方式 其他语言 内容模板 内容模板中的某一部分 内置 再决定保持版本原样 再听一遍最后几秒 再找一次 再次请求 再次选择同样的文件
再点 再点一次停止 再点一次可以继续往回 再点一次可以隐藏 再点另一节 再确认一次 再试一次 再输入一次同样的密码 再输入章号 决定 准则 准备好了 准备好后 准备工作 出了点问题 分享 分配工作 分钟 分钟内有效 分钟前 分钟前请求 分钟后再试 切换机构 划分 划分为 划分书卷 划分成段落 列表里没有 刚刚 刚刚申请
刚刚请求 创建一个机构 创建和更改角色 创建新角色 创建机构 创建账号 创建账号并四处看看 删除 删除所有段 删除账号 删除这一段 到 到达了服务器 刷新 前往 前往发布 前进 加入 加入需要联网 动态 勾表示已完成 勾选 勾选它 包含 包含的内容 协助管理团队 卡 卡或 印地语 印度尼西亚语 卷 卷书 历史记录
原因会和你的审核一起保存 原因已保存 参考资料 反馈 发布 发布之前 发布此项 发生了什么 发送 发送举报 发送到新手机 发送反馈 发送应用 发送给 发送邀请 发送链接 取消屏蔽 口头说明 另一位译者 另外 另有 只可原样分享 只在 只在此页面打开时使用 只对你隐藏对方添加的内容 只显示一次 只显示部分经段 只有
只有文字 只有这个语言得到它 只有这种语言会改变 只有音频 只能用一次 只要两部手机保持靠近 只要署上你的名字 可以下载 可以修改 可以在 可以对它留备注 可以恢复 可以把它找回来 可以收回 可以更改 可以查看或更改步骤 可以涵盖几节经文 可以重命名 可以阅读或更改 可以随意来回拖动 可分享和修改 可分享和改编 可用
可用于 可离线 可自由使用 可选 台账 各语言保留正在使用的版本 合计 同伴检查 同时进行 同步 同步与离线 名字 名称 名称里有 后 后面的步骤才能进行 向 向上拖动分隔线 吗 否 听 听一听 听不到你的声音 听众会点按这里 听众反馈 听反馈 听和读这段经文 听录音 听第 和 和另外 和手机分开放 和这个密码登录 回到
回到你的工作 回到经文 回复 回应来自 回答 回答几个问题 回译 回译人 回译人的备注 团队 团队会和这个版本一起听到 团队可以听到 团队对这个经段的备注 团队就能听到 团队已核实这个机构 团队来做 团队正在把它移到这里 国家 图片 圆点表示已开始 圣经 圣经文字 圣经覆盖范围的进展 圣经音频 在 在他们的屏幕上
在你完成之前只有你能看到 在你的资料库中 在使用 在审核人那里 在应用中 在指南编辑器中打开它 在新手机上 在新手机上打开 在新手机上打开相机 在新标签页中打开 在新设备上 在新设备上打开 在本设备上 在检查点 在线时 在自己的手机上点 在语音备注中说明了 在这个经段中 在这部手机上 在这里 在这里停下
在这里开始一个段落 在这里添加备注 在这里隐藏 在那之前 在那里下载新手机安装 地区或国家 地图 地图和影片 地图或词汇表术语 处 处添加备注 处理 处的备注 备忘录 备注 备注和之前的录音 复制 复制后修改 复制自 复述 外出工作时 多 大家可以打开全部内容 大家听懂了什么 大家要录音的内容 大纲 天 天以上
天以上没有新录音 天前 天后 天后已删除 如果 如果一直这样 如果不用这部分来录 如果你没有提出这个请求 如果手机丢了或被拿走 如果手机询问 如果拿不到新文件 如果有 如果没有 如果没有开始 媒体 字段 孟加拉语 学习 学习指南 学习资料 它不会听录音 它不是评判 它不能在手机之间共享 它也会成为你的登录密码
它们留在本设备上 它们需要更快的连接 它会写进记录 它会和审核一起写进记录 它会在这里打开以便编辑 它会自动更新 它会跟着学习内容 它会跟着这个经段 它出现的每个经段 它叫什么 它有的 它的代码 它的名称 它的意思 它都会自动更新 安装 完成 完成并请人检查 审核 审核中 审核人 审核人会在草稿旁边看到 审核从
审核和语音备注 审核流程 审核问题 宽度和它的经节多少相当 密码 密钥 密钥已保存 对 对准这个码 对所有人移除 对新成员有帮助 对方会在 对方的应用版本不同 导入 导入会继续 导入我们自己的内容 将移除 小尺寸副本已就绪 小时前 少 尚未发布 尚未同步的录音 尚未在此设备上 尝试次数太多 就是读者看到的样子 就点它
尼泊尔语 层级 屏幕保持常亮 屏蔽 工作 工作简报 已上传 已上传的录音 已下载完成 已不再分享 已与其他机构分享 已为 已为此团队关闭 已举报 已从 已保存 已保存在本设备上 已保持原样 已修改 已停止 已停止关注 已关联 已关联到 已关联到你的草稿 已关闭 已写进记录 已准备好 已划分 已创建 已删除 已加入 已勾选
已发布 已发送 已发送文件 已发送给 已向 已回到列表中 已回应反馈 已回答 已在 已在你的资料库中 已在资料库中 已在这部手机上 已复制 已完成 已将 已就绪 已开启 已开始 已开始录音 已归档 已录 已录好 已录音 已恢复 已打开 已拒绝 已接受 已提出移交给 已搁置 已撤销 已收到初始副本 已收到文件 已是最新
已有 已添加 已添加备注 已用 已略过 已登录 已移除 已经做过了 已经消失 已经记录下来 已联网 已认证的机构 已说完 已请 已请求 已跳过 已跳过检查点 已连接 已选 已选择 已通过 已重命名为 已锁定 已隐藏 带下划线的是关键词 帮他登录 帮助 帮助资料 并保存一份副本 并原样转给别人 并发送给他们做这项检查
并回到 并带有警告标记 并打开它以便命名 并把你加入团队 并推荐给每种语言 并标为待审核 应用图标 应该由别人来做 开 开启 开始 开始一个段落 开始使用 开始共享 开始录音 开始说话 张图片 归档 当前 录一个修改后的新版本 录下大家说的话 录下来 录制 录制修改 录制经段 录完即完成 录音 录音之后划分已改变
录音之后划分改变了 录音做好后就会到来 录音才能传过去 影片 往 待处理 很好 必填 必须通过后才能进行下一步 忘记密码 怎么说 怎么说它 恢复 想加入 想在 意思 成员 我 我们会在 我们在 我们的内容都在应用里吗 我会的语言 我的圣经 我的工作 我自己决定何时更新 或 或前面某个步骤制作的内容 或在你联网后传来
或放在某个关键词上 或更高版本 或添加字段 或点按这里 或短信请团队外的人 或者 或者不选 或者保持原样并说明原因 或者复制它 或者它所在的文件夹 或者打印出来 或者打字输入 或者拒绝 或者新建一个 或者模板中的某一部分 或者没有应用的人 或者添加你自己的 或者说明为什么不回答 或者通过 截至 所以 所有关键词
所有检查都已完成 所有步骤 所有经段 所有语言 手机 手机上已有的内容会保留 手机丢了 手机会问你放在哪里 手机并开启 才会收到 打开 打开一个页面 打开三张简短的卡片 打开关键词 打开参考资料 打开地图 打开学习 打开它 打开它的经段 打开它的页面 打开对方的申请 打开录音页面 打开成员列表 打开或关闭字段
打开手机的文件 打开扫描器 打开搜索 打开每种语言 打开相机 打开经段 打开设置 打开语言 打开过 打开这个版本 打开这个经段 打开这个词 打开这卷书 打开这次审核 打开这部手机的设置 打开退出登录 打开页面 扫描二维码 扫描他们的邀请码 扫码 批准了 找不到 把 把一个 把书卷划分为经段 把它下载到本设备上
把它放回列表中 把它放进你的资料库 把查找附近的手机称为 把相机对准二维码 把这个作为你的回答发送 报告 拒绝 拿到后再恢复它们 指南 指南和注释 按 按你自己的方式划分 按你输入的名称使用 按方框所示保留各段 按计划 按语言 按这些回答添加 换一种划分方式 换了新设备 据这部手机所知 探索 接下来 接受 接着第 推荐
描述 提示框 搁置 搜索关键词 搜索语言 搜索部分 撤回请求 撤销 播放 播放圣经时已暂停 播放备注 播放录音 播放或暂停 播放源音频时已暂停 播放的是哪个版本 播放经段 播放语音备注 播放这个词 收件箱 收听 收听它 改为口头说明 改了什么 放宽为 故事 数字表示有多少个 数字表示有多少人在等待 整个经段 整卷书
整本圣经 文件 文件中没有第 文件夹 文件已发送 文字 文字和音频 斯瓦希里语 新 新密码 新建 新建语言 新手机装好并打开 新手机要先装好 新文件可能有重要的修复 新模板 新版本 新的类型 新约 新约已录音 新语言群 方法 无时间点 无法保存副本 无法共享 无法分享 无法刷新这个列表 无法向这个地址投递邮件
无法在这里修改或发送 无法登录 无法读取报告 无法连接 无音频 旧 旧手机上是 旧约 旧设备丢失或被盗 时 时钟 是 是什么 是怎么运作的 是或否 是第 显示 显示全部 显示所有经段 显示所有语言 显示码 显示第 普通的云 暂停 暂时不选 更多圣经 更改 更新 更新已就绪 替换这一条 最后 最多 最多十分钟 最新 最浅
最深 最终批准 最近 最近使用 最近活动 有 有一段没有保存 有人因为 有人请你帮忙 有什么难以译回的地方 有反馈待回应 有反馈等待处理 有新内容 有新的安装文件了 服务 服务器上的录音 服务器不允许 服务器拒绝了 服务器拒绝了你 服务器正在打开它 服务器返回了 未保存 未关联 未删除 未包括 未发布 未发送 未回答
未完成的请求 未开始 未录音 未推荐 未添加 未移除 未联网 本 本圣经中有 本地听众 本地检查 本地网络 本设备 本设备上有 本设备会让你保持登录 本设备可以清除它 本设备处于离线状态 本设备联网后 本设备还有 术语 机构 权限 村庄 条件相同 条备注 条款和隐私 条注释 条记录 来源 来自 来自其他机构
来自队友的手机 某人 查找书卷 查找关键词 查找它的圣经 查找并添加另一本圣经 查找并连接附近的设备 查找语言 查找附近的队友 查看 查看所有人的工作 查看指南 查看每种语言的进展 查看预览 标题 根据 根据第 检查 检查了第 检查录音 检查点 检查验证码 模板 模板大纲 横条会逐渐填满 欢迎 欢迎回来 正在上传
正在下载 正在下载更新 正在与 正在从 正在使用 正在使用的版本保持不变 正在使用的语言会继续保留 正在保存 正在关注 正在加入 正在加载 正在加载报告 正在加载角色 正在发送 正在发送最新的更改和录音 正在听你说 正在寻找网络 正在录音 正在打开 正在播放 正在显示本设备保存的列表 正在查看 正在检查 正在检查本设备
正在检查这部手机 正在登录 正在等队友的手机 正在获取 此操作无法撤销 步 步骤 段 段原声 段已录好 段录音 段清理后的录音 每一段都会单独保存 每一段都录好后 每一段都说完后 每个扫码的人都会看到 每个段落单独录音 每个类型仍然可以打开 每周的录音 每次你录音或做了更改 每次修改都会保留 每次都要用同样说法的词
每段之间停顿一下 每种语言都有一个进度条 每种语言需要几分钟 每行一个 比如 沉寂 没有 没有与 没有删除任何内容 没有审核流程 没有文件 没有经段 没有网络也能工作 没有网络连接 没有通过检查 没有需要备份的内容 没有音频 没问题 注释 注释已保存在 泰语 活跃 浪子 消息 涵盖 添加 添加书卷 添加人员 添加你的回答
添加关键词 添加到 添加图片 添加圣经 添加备注 添加备注和关键词 添加帮助资料 添加时不会关联 添加更多 添加步骤 添加语言 添加语言后 添加这个词 添加问题 清理 清除这个邀请 点 点一下 点一下可以显示或隐藏 点它 点按 点按一个即可打开 点按停止 点按可以关闭 点按可以加入 点按可以去掉 点按可以开启
点按可以移除 点按可更改 点按右上角的蓝色按钮 点按并说话 点按打开 点按顶部的三条横线 点这里 然后 然后关闭 然后再回来 然后再试 然后再试一次 然后在那里新建一个文件夹 然后完成它 然后对准这里 然后打开 然后打开下一项检查 然后添加 然后点 然后点它 然后点按 然后由你选择请谁 然后画出你的图案 然后让出位置
然后返回 然后进入下一个问题 然后选择这个文件 照片 版 版已发布 版有 版本 版本和历史记录 版第 现在 现在以 现在使用 现在的 现成的流程 生成于 生成令牌 生成访问令牌 生成链接 用 用于 用于任何用途 用你的语言讲出来 用你自己的话说 用的文件 用这条声明为所有者署名 由 由你担任管理员 由你现在自己来做
由你选择何时更新 由团队检查 申请 申请加入 申请加入的人 申请蓝色认证标记 登录 登录后 登录后你就会立即加入团队 登录后就会立即加入 登录码或链接 的 的关键词 的关键词中 的内容 的副本 的反馈 的备注 的密码 的录音 的意思 的手机 的手机上保存 的手机下载 的手机传来 的手机共享 的手机在附近
的文件是较早的版本 的标题 的检查 的步骤 的段落 的用途 的申请 的经文 的经段 的经节 的讲解 的设置 的词 的说法 的邀请 的链接 的问题 的队友身边 盘 盘上 盘插回去 盘的名称 目前 直到完成 相同方式共享 相比 确认 社区 社区检查 离开 离线 种的 种语言 种语言中有 种语言没有目标 种语言添加到 秒 移交
移到这个标签页 移动 移动或移除 移除 移除这一步 移除这个术语 移除这个问题 移除问题 稍后会再试 空心 空间 立即同步 章 章中有 章有时间点 第 第一 第三 第二 等待 等待中 等待划分 等待开始 筛选 简介 管理 管理员可以恢复它 管理员可以更改 篇 类型 粗体 紫色 经段 经段地图 经段的路径 经节 经节时间点
经节编排 给 给你的 给其中一边更多空间 给团队的代码 给它起个名字 给它起名 给我发验证码 给新成员的安装文件 给译者写一条注释 给译者的注释 继续 继续共享 继续工作 继续录音 绿色 绿色的勾 缅甸语 编写指南 编号方式 编号方式同 编辑 编辑账号 编辑资料 网络 网络把 网络的码 翻译 翻译标题 翻译纲要
耶和华是我的牧者 联网后也会从网上下载 联网后会发送 联网后可以播放 背景 背景噪音很多 自 自动更新 自己的方式 自己的检查 至 至少 至少连接 节 节的备注 英语 草稿 落后 葡萄牙语 蓝色认证标记 蓝色认证标记表示 西班牙语 要与 要为哪些语言更改 要听的反馈 要怎样划分 要检查的内容 要求修改 要翻译什么
要重新登录 覆盖范围 见面时会从队友的手机传来 视频 角色 角色是 解散 计划 计划为 计算器 让 让两部手机保持靠近 让人加入 让他加入 让对方加入 记录 讲解这个页面 设备上的是唯一的副本 设置 设置密码 设置新密码 设置身份验证器 词 词典 词汇表 词语 译成 译者 译者会在那里收到它 该地址不接受此密钥 详细信息
语言 语言群 说出 说出来 说完后点按停止 说明 说明原因 说明有多少人听了 说法 说说他们说了什么 说说你在这里注意到了什么 请 请上传 请人帮忙 请你做 请保持此页面打开 请保持联网 请允许从这个来源安装 请先在 请先添加一种语言 请先退出登录 请再试一次 请再选一次 请别人做 请到应用商店更新 请发送新的验证码
请向 请回到 请在 请在手机设置中打开 请在每种语言的页面上设置 请在联网后重试 请在语言页面上设定目标 请填写标题 请待在开启了 请忽略这封邮件 请打开我们发到 请打开这个应用的设置 请把存储卡或 请把它存到存储卡或 请把这个名字记下来 请改用 请新建一个 请明天再试 请检查地址 请检查网络后重试 请检查网络连接
请检查网络连接后重试 请求 请求审核 请求检查 请添加一本 请点 请生成新码 请确认两部手机都已打开 请稍后再试 请等一分钟 请腾出一些空间 请要一个新码 请让两部手机保持靠近 请说明原因 请说明指南适用于哪里 请趁有互联网时下载 请连接一次互联网 请连接互联网 请选择 请重新加载页面再试 请重新登录 请重新索取一个
请重试 课 课程 谁可以使用你的作品 谁在听 谁来检查 谁来检查录音 谢谢你 豪萨语 负责 资料库 资料是怎样划分的 超过 距离最近一次上传 路线图 跳到某一章 跳过检查点 输入 输入它显示的验证码 输入它的名称 输入语言名称 输入语言的名称或代码 过期 返回 返回上一步 返回上一页 还不在本设备上 还剩 还有
还没传到服务器 还没有 还没有书卷 还没有人录过 还没有传到服务器 还没有内容 还没有划分 还没有到达服务器 还没有发布 还没有录音 还没有提供资料 还没有模板 还没有经段 还没有角色 还没有语言 还没有说法 还没有选择 还没有问题 还要上传 这一步完成 这一段说的经节 这一章没有音频 这不是 这个应用版本太旧
这个组的名称 这个经段上有 这个经段不在这种语言中 这个经段没有标明经节 这个经段没有音频 这个经段还没有关键词 这个经段还没有圣经 这个经段还没有录音 这个账号无法同步这个机构 这个邀请已经不能再用了 这个邀请已经被使用过了 这个邀请已过期 这个邀请无效 这也包括还在别人手机上 这些 这些文字不在任何经节里
这份副本也会一起没了 这是 这是之前的一个段落 这是怎么运作的 这是新的内容 这是最接近的 这条反馈是口头说的 这样的格式 这段录音还没有经节时间点 这种语言 这部手机出了点问题 这部手机可以清除它 这部手机的 这部手机的版本较旧 这部手机空间不够 这里有 这里有什么帮助 这里有什么难说的地方 这里未推荐
这里的内容都不会保存 这里还没有推荐任何圣经 进入下一个问题 进入下一步 进展 进度 进行中 连同版本 连接 连接应用 退出登录 适用范围 选出这个备份的所有文件 选到那一节 选填 选择 选择一个 选择一个人 选择一个角色 选择一卷书 选择一本圣经 选择下载的文件 选择参考资料 选择各段落从哪里开始 选择圣经
选择圣经和指南 选择备份 选择备份文件 选择备份文件夹 选择如何划分 选择编号方式 选择语言 选择这一节 选项 通常由 通知 通过 邀请 邀请人员 邀请会为你创建账号 邀请你的团队 邀请你的译者 那台设备联网后 邮箱 部分 都会移到新段落下的 配合 里 里程碑 重做 重命名 重新保存 重新开始 重新录一遍 重新录音
重新显示对方添加的内容 重新索取一个 重试 针对 针对第 铃铛会通知你 链接 链接一个部分 链接在 链接模板中的某一部分 锁 长按可以选择其他经节 长按选择 问了什么 问题 问题集 阅读全部 队友的 阿姆哈拉语 阿拉伯语 附近共享 附近的设备 隐私 隐藏 隐藏各段 需署名 需要 需要两部手机都有 需要修改 需要处理
需要联网 需要重新做 需附上这条署名 音频 音频无法播放 音频还不在本设备上 页面 项 项更改 项权限 项检查 项目 顺序 顾问 顾问检查 预览 预览时不会发送任何内容 题 首先 验证码不对
$w$, E' \n'), '\s+') w
  on conflict (word) do update set langs = k.langs || excluded.langs where not k.langs @> excluded.langs;

update masked.known_words k set labels = k.labels || array['en']
  where not k.labels @> array['en'] and k.word in (select regexp_split_to_table(btrim($w$
about access account active activity acts adapt add address admin against ahead alerts all already also another answer any anyone app approval approve archive
archived ask asked assign assigned assistant audio average back back-translate background backup before behind being block blocked blue bold both bottleneck
brief bring browse built calculator callout can't caption careful change changed changing chapter chapters check checked checkers checking checkpoint checks
choices choose chosen circle clean cleaned clear cleared close cluster clusters code comment community complete confirm connect connected consultant content
continue coordinator copied copy copyright country coverage create creating credit critical culture custom decide decline defined delete deleted deleting deny
description details dialect dictionary did directions divide divided document don't done download downloading draft draw each earlier edit editor email end enter
equals every everyone evidence example experimental expired expires explore export feedback fewer filter final find finish five flow flows folder follow follows
for forgot forward four framework free from full general generate get getting give global glossary group guide guidelines guides happened heading headings hear
helps hidden hide hides history holds home how i'll illustration important importing inactive inbox install instead introduction invite invited item its join
joining just keep kept key kind kinds language languages last latest leave left less lesson let letters level levels library license licensed link linked links
list listed listen listener listeners listening live loading local location locked longer look looks make making manage management map material meaning meanwhile
media member members message messages method milestones month monthly more most move must name nearby needs never new next nice nobody none not note notes
nothing notifications now number numbered numbering off offer offered offline old onboarding one online only open opened opening opens operations optional
options orange organization original other our ours out outline outside own paragraphs part passage passages password pause paused peer pending people percent
period photo pick picture pictures planned play played playing plays plus policy preferred preview previous privacy profile progress psalm public publish
published publishing purple put question questions quick quiet reaching reading ready ready-made recent recommend recommended record recorded recording
recordings redo reference refresh remove removed removes removing rename replies reply report reporting reports request requests required resource restarting
restore restored restoring resume resumed retelling retry review reviewer reviews revised revoke roadmap role roles run same save saved saving saying scan scroll
search searching secret section sections see send sending sent set settings setup several sexual shape share shared sharing show shown shows sign sign-in signed
signing silence some someone something songs source spam square stalled start started starting status step steps stop stopped storage stories streams structure
study suggest suggested switch sync syncing take tap target team teammates teams template templates term terms testing text texts the their then they this throw
timings title today together total translate translation translator translators triangle try turn type unblock under understood undo ungroup unread untitled
update updates upload uploaded uploading uploads use used usually verified verse verses versification version versions video videos view viewing violence voice
waiting waits watch weekly welcome what what's where which who whole with withdraw word words work working write written wrong year yes yesterday you you're your
yours
$w$, E' \n'), '\s+'));

update masked.known_words k set labels = k.labels || array['fr']
  where not k.labels @> array['fr'] and k.word in (select regexp_split_to_table(btrim($w$
accepter accueil active actives activité activé adapter adapté administrateur adresse affiche afficher affiché aides ajouter ajouté aller ancien anciennes
anglais anglaise aperçu approbation archivé arrêter arrêté attention attribuer aucun aucune audio auditeurs aujourd'hui aussi autre autres avancer avant avec
avis bibliothèque bien bienvenue blocage bloquer boîte brouillon c'est calcul calculatrice carte cercle cet cette champs changement changements changer chapitre
chapitres chaque chargement chercher chez choisir choisis choisissez choisissez-en choix circuit circuits clé coche code comme commencer commencé commencée
comment commentaire communauté compte conditions confidentialité configuration configurer confirmer connecter connecté connexion consignes consultant contenu
contexte contient continuer coordinateur copie copier copié couverture coéquipiers création créer d'autres dans demande demander demandes demandé dernier
dernière dernières des description dessinez dictionnaire différent dinka dire directives diriger dit dites dites-le diviser document documents doit domaine
donner dossier débloquer débloqué début décider déconnexion découpages découper découpé dégrouper déjà démarrage déplacer désactiver désactivé détails e-mail
effacer effacé elle encadré enregistrement enregistrements enregistrer enregistré enregistrés ensemble ensuite envoi envois envoyer envoyé envoyée essayer
exemple expire expiré explication explorer facultatif faire fait faite faux fermer feuille fichier filtrer finir garder gardé gardée glossaire gras grec grecque
groupe groupes guide guides général gérer harcèlement hier historique hors hébraïque hébreu icône ils image images important importation inactive installer
internet intégré inviter invitez j'ai jamais jeter jour l'enregistrer l'envoyer l'ouvrir l'utiliser l'écouter l'équipe laisser laissé langue langues latine
lecture les leur leçon lien liens lier lignes lire liste livre livres localisation légende maintenant masque masquer masqué membre membres mensuel mention mes
message messages mettre minutage mis mise modifier modèle modèles moi moins mois mon montrer mot mots médias méthode n'enregistre n'importe nettoyer nettoyé
niveau niveaux nom noms non note notes notifications notre nouveau nouveaux nouvel nouvelle numéro numéros numérotation numérotés nécessite népalais objectif
obligatoire options organisation oui ouvert ouverte ouverture ouvre ouvrir par paragraphes partage partager partie partir pas passage passages passer pause pays
personne personnes peu photo plan plus plusieurs point politique pour prendre prochaine profil progression proposer proposition proposé protestante provisoire
préparation préparer prévu prêt prête psaume publication publier publiée publiées période quand quel quelqu'un quels question questions qui quitter quoi rapport
rapports recherche recommander recommandé recommencer redemander refuser regarder registre regrouper rejoindre remarques renommer renvoyer reprendre responsables
restaurer restaurée restitution retirer retirées retour retrait retravaillé revenir rien russe rythme réception récits réessayer référence réglages répondez
répondre réponse réponses rétrotraduction rétrotraduire rôle rôles s'affiche saisissez sans sauvegarde sauvegarder sauvegardé scanner section sections sens ses
session seulement signalement signaler son stockage suggéré suggérée suivant suivre suppression supprimer supprimé supprimée sur synchronisation synchroniser
série tapez terme terminé terminée terminés texte textes titre titres total touchez tous tout toute toutes traducteur traducteurs traduire travail trouver type
téléchargement télécharger une utiliser utilisé utilisée verrouiller versets versification version versions vidéo vidéos violence visible voir vos votre vous vue
vérificateur vérificateurs vérification vérifications vérifier vérifiez vérifié vérifiée écouter écoutez écouté écrire écrit écrivez élément équipe étape étapes
état
$w$, E' \n'), '\s+'));

update masked.known_words k set labels = k.labels || array['es']
  where not k.labels @> array['es'] and k.word in (select regexp_split_to_table(btrim($w$
abierta abierto abre abriendo abrir abrirlo aceptar aceptarlo acerca activado actividad activo activos actualiza actualización actualizar adaptar además
administrar agregar agregarle ahora ajustes algo alguien almacenamiento ambos anteriores antes antiguo apartado apartar aprobación archivadas archivado asignado
asignar asistente atrás audio avance ayer ayudas azul bajar bandeja biblioteca bien bienvenida bloqueado bloquear borrado borrador borrar busca buscando buscar
buscarla cada calculadora cambiando cambiar capítulo capítulos cargando carpeta cerca cerrar clave cobertura comentario comentarios como compartiendo compartir
compañeros completo comprobar comunidad con conectado conectar configuración configurar confirmar conservar consultor contenido contiene continuar contraseña
coordinador copia copiado copiar correo crea crear crédito cualquiera cuenta cuándo cuánto círculo código cómo dar debe decidir decir decirlo dejar dejarlas
dejarlo desactivado desactivar descargando descargar descargarlo descripción deshacer detalles detener detenido dibuja diccionario dicha dicho digital dilo dinka
dirección dirigir dividido dividir documento dominio día dónde editar editor ejemplo elegidos elegir elemento elige eliminar empezado empezar empieza encargo
enlace entienden enviada enviado enviando enviar enviarla enviarlo equipo escanea escanear escribe escribir escrito escríbela escuchar escucharla esperando
esquema estado este estudio está explicación explorar falta filtrar flujo flujos formas foto fragmentos fuera general glosario grabaciones grabación grabado
grabados grabando grabar grabarla grabarlo griega griego gris grupo grupos guardada guardado guardando guardar guía guías hacer haz hebrea hebreo hecho hechos
historia historial historias hoja hola hoy idioma idiomas igual imagen importante imágenes inactivo inactivos incluido informe informes inglés iniciar inicio
instalar instrucciones intentar introducción invitar latina lección leer leyenda leyendo libro libros licencia limpiar limpio lista listo listos logros los luego
líderes líneas mal mapa marca material media medios mejor menos mensaje mensajes mensual mes meta miembro miembros mientras mira mirar mis mostrar mover muestra
más método nada necesita negrita nepalí ninguna ninguno nivel niveles nombre nota notas notificaciones novedades nuestra nuestras nueva nuevo numeración numerado
nunca número números obligatorio oculta ocultar oculto oferta ofrecido opcional opciones organización original otra otras otro otros oyentes palabra palabras
panel para parte pasaje pasajes paso pasos pausa pausar pautas país pedido pedir pedírselo pendiente perfil personas período pide pidió plantilla plantillas
política ponerla por pregunta preguntar preguntas prepara preparando primero primeros privacidad probar protestante publicadas publicado publicar publicaste
punto párrafos quitar quién qué recomendada recomendar recuadro recuperarlas referencia registro relato reportar reporte reproducido reproduciendo reproducir
responder responderla respondieron respuesta respuestas restaurar resumen retirar retomó retrotraducción retrotraducir reuniendo revisa revisando revisar
revisarlo revisas revisiones revisión revisor revisores ritmo rol roles rusa salir salmo saltar secciones sección seguir según sesión significado siguiente sin
sincronización sincronizando sincronizar solicitud solicitudes solo subidas subido subiendo subir sugerido sus también terminar texto textos tipo tipos toca toda
todas todavía todo todos total trabajando trabajará trabajo traducen traducir traductor traductores trayendo tus tuyo término términos título títulos ubicación
una unirse usa usar usarlo varias vence ver verde verificaciones verificación verificada versificación versiones versión versículos video videos viendo vincular
vincularlo violencia vista volver vínculos ámbar última últimas últimos
$w$, E' \n'), '\s+'));

update masked.known_words k set labels = k.labels || array['pt']
  where not k.labels @> array['pt'] and k.word in (select regexp_split_to_table(btrim($w$
aberta aberto abre abrindo abrir aceitar acesso adaptar adicionado adicionar administrador agora agrupar ainda ajudar ajudas algo alguém alterado além anteriores
antes antigo apagado apagar aparece aprovação armazenamento arquivado arquivados arquivo assistente atividade ativo ativos atribuir atualizado atualizar
atualização atualize avançar backup baixando baixar biblioteca bloqueado bloquear boas-vindas bom briefing buscar cada caixa calculadora cancelar capítulo
capítulos carregando chave cinco cobertura colegas colocar com comentário comentários começada começado começar como compartilhando compartilhar completo
comunidade concluído conectado conectar configurar configuração configurações confirmar conjunto consultor conta contexto conteúdo continuar contém convidado
convidar coordenador coordenar copiado copiar criar crie crédito cânticos círculo código dar decidir definida deixada deixado deixar denunciar denúncia depois
desagrupar desbloqueado desbloquear descrição desenhe desfazer desligado desligar destaque detalhes dica dicionário diferente diga digital digite dinca
diretrizes dito dividido dividir dizer documento domínio e-mail editar ele encontrar endereço enquanto entendem entendi entrada entrando entrar entre enviado
enviando enviar envios equipe errado esboço escolha escolher escolhido esconde esconder escondido escrever escrito esperando este estrutura estudar estudo está
etapa etapas excluir excluído exemplo expira explicação explorar falada falar fale falta fazer faça fechar feita ficar ficha filtrar fluxo fluxos fora formas
foto função funções geral gerenciar glossário gravada gravadas gravado gravando gravar gravação gravações grega grego grupo grupos guardado guia guias hebraica
hebraico histórias histórico hoje idioma idiomas igual imagem imagens importante inativo inativos inglês instalar introdução início item juntos latina legenda
ler licença ligado linhas link lista livro livros lição localização líderes mais manter manteve mantida mapa marcação material membro membros menos mensagem
mensagens mensal meta meu minha minhas modelo modelos mostra mostrar mover mudando mudanças mudar método mês mídias nada negrito nenhum nenhuma nepalês nesta
neste ninguém nome nomes normalmente nossa nossas nota notas notificações nova novidades novo num numerado numeração nunca não níveis nível número números obter
ocultar oculto oferecido oferecidos oferta olhar onde ontem opcional opções organização orientações original outra outras outro outros ouvindo ouvintes ouvir
padrão painel palavra palavra-chave palavras palavras-chave para parado parar parte participar parágrafos passagem passagens pasta pausar país pedida pedido
pedidos pedir pediu pendente perfil pergunta perguntar perguntas período pesquisar pessoas política ponto por precisa preparando preparar primeiro privacidade
procurando procurar progresso pronta prontas pronto protestante provisória prévia próxima próximo próximos publicada publicadas publicar pular quais qualquer
quando quanto quatro quem rascunho receber recomendado recomendar reconto recusado recusar refazer referência registro relatório relatórios remover removidas
removido renomear reproduzir responder resposta respostas retirar retrotraduzir retrotradução revisar revisor revisão revisões ritmo russa sair salmo salvar
salvo segue seguir selo sem sempre sendo senha seria seu seus seção seções significado sim sincronizando sincronizar sincronização situação sobre sua suas
sugerida sugerido também tentar terminar termo termos texto textos tipo tipos tirar tocando tocar todas todo todos toque total trabalhando trabalho tradutor
tradutores traduzem traduzir trazer trechos trocar tudo título títulos uma usa usada usar vai vendo ver verificada verificado verificadores verificar verificação
verificações versificação versão versículos versões vincular violência visão visível você voltar voltou várias vão vídeo vídeos vínculos áudio ícone última
últimas último últimos
$w$, E' \n'), '\s+'));

update masked.known_words k set labels = k.labels || array['sw']
  where not k.labels @> array['sw'] and k.word in (select regexp_split_to_table(btrim($w$
acha aikoni aina akaunti alama alika aliomba ameomba amua andika angalia anwani anza anzisha arifa asili baada badala badilisha bado baki barua bluu bora cha
chagua chaguo chanzo chapisha cheza chukua dashibodi dokezo duara endelea faharasa faili fanya faragha folda funga fungu fungua futa gawanya gusa hadithi
haijachapishwa haijajumuishwa haijaongezwa haijatumwa haijaunganishwa haijawekwa haikupita haikutumwa haina haipendekezwi haiwezi haki hakijarekodiwa hakimiliki
hakuna hali halijatumwa hapana hati hatua haziko hazina herufi hifadhi hili historia huficha hufungua huhesabiwa huhitaji huonekana huonyesha huwezi idhini
idhinisha iko ilifunguliwa iliyosafishwa imeachwa imeandikwa imeanza imebadilishwa imechaguliwa imechapishwa imefanyika imefichwa imefunguliwa imefungwa
imehifadhiwa imeisha imekamilika imekwama imeombwa imeondolewa imeongezwa imerekebishwa imerekodiwa imesasishwa imesemwa imeshindwa imesimama imetengenezwa
imetumwa imeunganishwa imewashwa imewekwa imezimwa ina inaandaa inaangalia inaanza inachapisha inacheza inachofanya inafaa inafanya inafuata inafungua inafunguka
inafuta inahesabu inahifadhi inahitaji inahusu inaingia inaisha inajiunga inakagua inaomba inaonekana inaongeza inaonyeshwa inapakia inapakua inapata
inapendekezwa inarekodi inashiriki inasoma inasubiri inatafuta inatengeneza inatoka inatuma inatumika ingia iombe ipakue irekodi itafute itume itumie iunganishe
iweke jamii jana jaribu jibu jina jinsi jipya jiunge jukumu jumla juu kabla kagua kaguzi kale kama kamili kamusi karibu kasi kataa katika kazi kiache kichupo
kichwa kidogo kifaa kifungu kijani kijivu kikasha kikokotoo kikundi kila kile kilichobadilika kilichokuwa kilichorekodiwa kilichotokea kimegawanywa kimerekodiwa
kimya kina kinachofuata kinachopatikana kinakaguliwa kinasubiri kiolezo kipengele kipindi kipokee kipya kisaidizi kisanduku kisha kitabu kitu kiungo kizuizi kosa
kuhusu kuingia kujifunza kujiunga kumbukumbu kuna kundi kupakua kurekodi kuripoti kusikia kusimulia kusoma kutazama kutoka kuwa kwa kwenda kwenye lazima lengo
leo leseni liandike lijibu lilipo linahusu linatumika lugha maana maandalizi maandiko maandishi mabadiliko machaguo madokezo maelekezo maelezo maendeleo mafungu
mahali majaribio majibu majina majukumu maktaba makundi mali maliza maneno maombi maoni mapendekezo marejeo masharti maswali matoleo matumizi maudhui mbele mbinu
mchoro mfano miezi mimi miongozo mipangilio mistari mitiririko mkaguzi moja mpangilio mpe mpya mratibu mruhusu msaidizi mshauri msikilizaji msimamizi msimbo
mtafsiri mtandao mtandaoni mtazamaji mtiririko mtu muhimu muhtasari muunganisho mwaka mwaliko mwanachama mwanzo mwenye mwenzako mwezi mwisho mwombe mwongozo
nakala nakili namba nambari nani nchi ndiyo neno nenosiri ngazi nina nje njia nukta nyakati nyenzo nyingine nyuma nzuri omba ombi ona ondoa ongeza onyesha orodha
pakia pakua pamoja pendekeza pendekezo picha programu rahisi ramani rasimu rejeshi rekebisha rekodi ripoti rudisha ruhusa saa safari sasa sasisha sasisho sauti
sawa sawazisha sehemu sema sera seti seva shirika shiriki shughuli sijui sikiliza simamisha sitisha soma somo sura swali taarifa tafadhali tafsiri tafuta
tahadhari tayari tengeneza timu toa toka tokeni toleo tuma tumia tunaleta uandike uchore ufunguo ujumbe ukaguzi ukimya ukubwa ulichosema ulio umeingia umeombwa
unahusu unakagua unatazama unayoibadilisha unganisha upakiaji usimulizi utamaduni utangulizi vichwa video vifungu vimekamilika vimepakiwa vimerekodiwa vingine
violezo viongozi vipande vipengele visaidizi vitabu viungo vurugu vyenye vyote wachague wakaguzi wakati waliotengeneza wanachama wanachoruhusiwa wapi
wasikilizaji watafsiri watajibu watu wazi weka wengine wenyeji wenzako wewe wiki wimbo wote yaliyochapishwa yamekataliwa yangu yetu yeyote yote yoyote zaburi
zaidi zako zambarau zangu zenye zima zinasubiri zote zuia
$w$, E' \n'), '\s+'));

update masked.known_words k set labels = k.labels || array['id']
  where not k.labels @> array['id'] and k.word in (select regexp_split_to_table(btrim($w$
ada admin akhir akses aktif akun alamat alat alur anda anggota apa arahan arsipkan arti artinya asisten asli atau audio ayat baca bagaimana bagi bagian bagikan
bahan bahasa bahasanya balasan balik bantu bantuan banyak baris baru batalkan bawaan beberapa belum bentuk berakhir beranda berbagi bergabung berhenti beri
berikutnya berisi bersama bersamaan bersih biarkan biasanya biru blokir buat budaya buka bukan bulan bulanan butir cabut cadangan cakupan cara cari catatan
catatannya centang cerita coba contoh daftar dalam dari dasbor datang dekat dengan dengar dengarkan detail diarsipkan dibuat dibuka dihapus dijeda dikerjakan
dikesampingkan diminta dimulai dinomori dipakai diperbaiki diperiksa dipertahankan dipilih dipulihkan diputar direkam direkomendasikan disalin disarankan
disediakan disembunyikan disesuaikan disimpan ditambahkan ditampilkan ditawarkan diterbitkan ditinggalkan ditolak ditulis diubah diucapkan diundang dokumen
domain draf editor email empat enam fase file folder foto gabung gambar ganti garis gunakan hak hanya hapus hening hentikan hijau hubungkan ikon ikuti impor ini
isi istilah item izinkan jangan jawab jawaban jawabannya jeda jenis jenisnya jika judul judulnya juga jumlah kabar kali kalkulator kamus kapan kartu kata
kata-kata kebijakan kecepatan kedaluwarsa keduanya kekerasan keluar keluarkan kemarin kembali kerangka kesampingkan ketentuan keterangan ketik ketuk kirim kitab
klaster kode kodenya kolom komentar komunitas koneksi konsultan konten koordinator kosong kotak kumpulan kunci kuning kuno kurang lain lainnya lalu lama langkah
langsung lanjut lanjutkan laporan laporkan latar lebih lengkap letakkan letaknya lewat lewati lihat lihat-lihat lingkaran lokakarya lokasi macet maju manual
masuk masukan masukkan mati matikan mazmur media melaporkan membaca membantu membuat membuka memeriksa memerlukan memimpin meminta memuat memulai memutar
menambahkan menampilkan mencari menerbitkan menerjemahkan mengambil mengatur mengenal mengerjakan mengganti menghapus menghitung menghubungi mengikuti mengirim
mengubah mengumpulkan mengundang mengunduh mengunggah menugaskan menunggu menurut menyembunyikan menyiapkan menyimpan menyinkronkan merah mereka merekam metode
milik minta muat mulai mundur nama nama-nama namanya nanti negara nomor notifikasi offline opsi orang organisasi otomatis pakai paling panduan paragraf pasal
pasang pedoman pekerjaan pelajaran pembaruan pemeriksa pemeriksaan pemilik pemimpin pencantuman pencapaian pendahuluan pendengar penerjemah penerjemahan
pengaturan pengenalan penggunaan penjelasan penomoran penomorannya penting penyimpanan per peran perangkat perannya perbarui perekaman pergi perikop periksa
peringatan periode perjalanan perkembangan perlu permintaan perpustakaan persetujuan pertahankan pertanyaan pertanyaannya perubahan pesan peta petunjuk pilih
pilihan pindah pindahkan pindai posisi potongan pratinjau privasi putar putuskan referensi rekam rekaman rekan rekomendasikan ringkasan riwayat salah salin sama
sandi sangat satu saya sebagai sebelum sebelumnya sebuah sebutkan sedang sederhana sedikit sejak sekadar sekarang selesai selesaikan seluruh sembunyikan
sementara semua semuanya seorang seperti sepi server seseorang sesuai setempat setiap setujui siap siapa siapkan simpan sinkronisasi status struktur studi sudah
susun tahap tahun tambah tambahkan tampil tanpa tanyakan target tarik tautan tautkan tawaran tebal teks tempat templat templatnya tentang terbaru terbitkan
terbuka tercantum terhubung terima terjadi terjemahan terjemahkan terkirim terkunci tersimpan tertinggal terverifikasi tetap tidak tinggalkan tingkat titik token
tolak tulis tunjukkan ubah ucapkan ukuran ulang ulangi umum undang undangan unduh unggah unggahan ungu untuk urungkan versi versinya video wajib waktu
$w$, E' \n'), '\s+'));

update masked.known_words k set labels = k.labels || array['tl']
  where not k.labels @> array['tl'] and k.word in (select regexp_split_to_table(btrim($w$
access account address admin aking aklat aklatan ako aktibidad aktibo aling alisin alok ang ano anong antas anuman aprubahan aralin araw-araw assistant asul
audio awit ayon aytem backup bago bagong baguhin bahagi bakante balangkas balik-salin bansa basahin bawat bawiin berde beripikado bersiyon bilang bilog binabasa
binago binawi binubuksan binubura binuksan binura bold borador brief bukas buksan bumalik buong burahin buwan calculator caption checkpoint code daloy dashboard
dati diksiyonaryo dina-download dokumento editor email filter folder gabay gagawin gamitin gawain gawin ginagamit ginagawa ginamit ginawa gumagawa gumawa hakbang
hanapin hanay handa hatiin higit hinahanap hindi hinihiling hinihintay hiniling home huling humiling huminto huwag i-archive i-block i-clear i-download i-edit
i-install i-link i-off i-pause i-play i-publish i-record i-report i-save i-scan i-tap i-type i-unblock i-undo i-update iba ibaba ibahagi ibalik ibang ibigay icon
idagdag idinagdag iguhit ihinto ikaw ikonekta ilagay ilalathala ilang ilathala ilipat iminumungkahi ina-upload inaalis inalis inbox iniaalok inimbitahan
inirerekomenda iniwan ipadala ipagawa ipakita ipinapadala ipinapakita irekomenda isalin isang isantabi isara isinantabi isinasalin itaas itago item itigil
itinakda ito ituloy kabanata kabuuan kahapon kahilingan kahilingang kahon kahulugan kailan kailangan kailangang kalagayan kamakailang kapwa karahasan karaniwang
karapatang-ari kasabay kasali kasalukuyang kasama kasaysayan katumbas key komento komunidad konsultant konteksto koordinador kopyahin kultura kumokonekta
kumonekta kumpirmahin kumpleto kumpol kusang labas lahat laktawan lalabas larawan lila limang linisin lisensiya listahan litrato live lokal lokasyon lumang
lumipat maayos mabubura mag-e-expire mag-imbita mag-record mag-save mag-scan mag-sign mag-type mag-upload magdagdag maghanap magkakasama magpalit magpasya
magpatuloy magsimula magsimulang magtakda magtalaga mahalaga maikling makinig malapit mali manatili mapa mas materyal materyales may-ari media mensahe mga
miyembro mukhang mula muling na-publish na-record na-restore na-save na-update na-upload nagawa nagbabahagi nagbubukas naghihintay naglo-load nagpatuloy
nagpe-play nagsa-sign nagsi-sync nagsimula nagsisimula nahuhuli naipadala naka-off naka-on naka-save naka-sign nakabinbin nakakandado nakakonekta nakalista
nakapasok nakasulat nakatago nalinis nangyari napalitan napili naputol nasa nasagot nasimulan naunang nauuna nauunawaan ngayon ngayong nilalaman nilo-load
nire-record nirerepaso notification numero offline online opsiyonal organisasyon orihinal out paano pag-aaral pag-apruba pag-sync pag-usad pagdating pagkilala
paglalarawan pagnunumero pagre-record pagrepaso pagsisimula pagsubok pagsusuri pagtingin pakinggan palatandaan palitan pamagat pamahalaan pamamaraan pampublikong
panatilihin pang pangalan pangkat panimula papasukin para pareho password patakaran piliin pina-publish pinagmulang pinagsasaluhang pinakabago pinanatili preview
privacy profile pumili pumunta puna punang reference rekording repasuhin roadmap saan sabihin sagot sagutin saka saklaw salita salitang sanggunian sangguniang
sarili sariling sasagot secret seksiyon sekswal settings setup share simula simulan sinabi sine-save sino sinuman sinusuri sipi stream subukan subukang sulit
sumagot sumali sumulat sundan suriin susing susunod tagarepaso tagasalin tahimik takbo talaan talahuluganan talata tanggapin tanggihan tanong tao tapos tapusin
target team teksto template termino tinanggihan tingnan tinitingnan tinitipon tuklasin tungkol tungkulin ulat umalis update updated uri video voice wala walang
wika
$w$, E' \n'), '\s+'));

update masked.known_words k set labels = k.labels || array['ha']
  where not k.labels @> array['ha'] and k.word in (select regexp_split_to_table(btrim($w$
a'a abin abokan abokin abu abubuwan abun adireshi adireshin aika aikawa aiki ajiye akwai akwatin al'ada al'umma alama alamar allon ambaton amfani amfanin amince
amincewa amsa amsarku amsoshi amsoshin asusu ayoyi ayoyin ayyuka ayyukan babi babi-babi babin babobi babobin babu bai bar baya bayanai bayanan bayanin bayaninku
bayaninsu bidiyo bidiyoyi bidiyoyin bincike bisa bita bitar bitoci buri buƙatar buƙatarku buƙatunku buɗe canja canje-canjen cikakken ciki cikin cire da'ira
daftari daftarinku daga daidai daidaita daina dakata dakatar darasi dawo dole duba duban dubawa dubawar duk duka dukan fage fara farawa fasali fasalin fassara
fassarar fayil faɗa faɗe faɗi filaye filayen fita fitar foldar gaba gabatarwa gajeren gajeriyar gama game gari gayyaci gayyata gayyatar gayyatarku girka goge
gudanar gudanarwa gwada gwaji gyara hanya harshe harshen harsuna harsunan harsunansa haruffa haɗa hoto hotuna imel ina inda irin izinin jagora jagorar jagorori
jagororin janye jeri jerin jerinku jin jiya kada kafa kafin kai kalkuleta kallo kalma kalmar kalmarku kalmarsu kalmomi kalmomin kammala kan kanun karanta karkasa
karɓa karɓi kashe kayan kaɗan koma komai kore kowa kowane kulle kun kuna kundin kunna kuskure kwafa kwafi kwafin kwanaki kyauta labarai lamba lambar lambobin
layuka littafi littattafai loda lokaci lokutan ma'ana ma'anar ma'anarta mabuɗan mabuɗin mafi maganar mahaɗai mahaɗi mahaɗin mai maimaita makonni mallakar manufar
mashawarci masu mataimaki matakai matakan mataki matakin matsar matsayai matsayi matsayin matsayinsa maɓalli maɓallin memba membobi muhimman muhimmi muhimmiyar
muna mutane mutanen mutum naku namu nassi nassin nassosi nassosin nau'o'in nazari nazarin naɗa naɗawa naɗe-naɗe naɗi naɗinku nemi nemo nuna ra'ayi raba rage
rahotanni rahoton roƙi rubuta rubutu rubutun rufe rukuni rukunin rukunoni ruwan sa'o'i sababbin sabbin sabo sabon sabunta sabuntawa sabuwar saita saituna
saitunan saka sake sakin saman samfuran samfuri samfurin samfurinsa sanarwa sannan sashe sauke sauran saurara saurari saurin sauti sautin sauya saƙon shafin
sharhi sharhinku sharuɗɗa sharuɗɗan shawara shekara shiga shigar shiru shirya shunayya shuɗi siga sigar sigogi sigogin sirri soke suna sunan sunanku sunansa
sunaye sunayen sura tabbatar taimaka taimako take taken tambaya tambayar tambayoyi tambayoyin tana tare tarihi tarihin taswira taswirar tawaga tawagar tawagarku
tayi taƙaitawa taɓa toka toshewa tsaftace tsallake tsara tsare-tsaren tsari tsarin tsaya tsofaffin tsohon tsohuwar tukuna tura umarnin wallafa wanda wane wani
wannan warware wasu watsar waƙoƙi waɗanda waɗanne wurare wuri wurin yan yana yanke yanzu yau zabura zagaya zai zana zane zango zaɓi zaɓuɓɓuka zuwa ƙamus ƙara
ƙarewa ƙari ƙarin ƙarshe ƙasa ƙirƙiri ƙungiya ƙungiyar ƙungiyarku ɓangare ɓangarori ɓoye ɗakin ɗigo ɗora ɗorawa
$w$, E' \n'), '\s+'));

insert into masked.word_lists (kind, word)
  select 'name', w from regexp_split_to_table(btrim($w$
grace faith joy ruby amber pearl lily daisy ivy violet iris jade dawn eve hazel olive holly heather crystal charity prudence felicity verity constance angel
gloria victoria patience mercy blessing blessings precious comfort goodness hunter mason carter cooper taylor tyler parker christian summer autumn april june
august destiny trinity genesis eden sage reed heaven nevaeh miracle promise wisdom justice sunday friday neema amani imani baraka rehema furaha zawadi tumaini
upendo juma asha salama subira faraja heri bahati pendo zuri nuru nyota maua saidi hamisi malaika mwana jabali amina daudi yohana petro paulo maria mariamu yesu
musa isa haruna yusufu ibrahimu isaka yakobo samweli danieli ruthu esta marko luka mathayo tito sani lami talatu nasara albarka bala rana wata sarki paz sol rosa
alba cruz ángel ángeles angeles jesús jesus dolores mercedes pilar consuelo esperanza soledad socorro remedios milagros gracia victoria salvador santos clara
linda blanca flor estrella fe león leal reyes josé jose maría juan pedro pablo lucas marcos mateo graça glória gloria vitória esperança fé luz reis ramos pierre
rose marguerite aimée désiré grâce fleur noël noel pascal clément innocent espérance dieudonné trésor marie jean paul jacques joseph michel dewi putri putra budi
surya bintang cahaya eka dwi agus wahyu kurnia iman setia sari bunga melati ratna dian adi ligaya tala bituin أمل نور إيمان ايمان كريم جميل أمين امين صالح سعيد
خالد حسن محمد أحمد احمد علي فرح هدى رحمة بركة منى مريم آدم نعمة وسام ربيع رمضان جمعة عادل فضل خير نجاح وفاء صفاء شروق أسماء رجاء هبة دعاء إسلام سارة جهاد كمال
جمال يوسف عيسى موسى داود داوود إبراهيم ابراهيم يعقوب إسحاق سلام ناصر منصور مبارك عبد الله حياة سماح سمير ماجد وليد رامي نادر طاهر طارق زين ليلى سلمى أمير جابر
يحيى زكريا يونس أيوب سليمان هارون حنا يوحنا بولس بطرس مرقس لوقا متى راعوث أستير دانيال صموئيل عزرا نحميا إشعياء إرميا ميخا عماد أنس إياد بشير عمر عمار عثمان आशा
उषा ज्योति प्रकाश सूरज अमर विजय जय राम कृष्ण गीता सीता प्रेम शांति शान्ति कमल सुमन पूजा आनंद आनन्द संतोष सन्तोष संगीता कविता रचना वर्षा दीपक किरण तारा रवि सागर
विकास विनय प्रीति आरती माया मीरा राज सपना पुष्पा लता मोहन विश्वास कल्पना अर्चना नेहा अंजलि अनु रोशनी चंदन दया शीला अनिल सुनील गोपाल हरि शिव लक्ष्मी सरस्वती
इन्द्र भगवान बहादुर श्रेष्ठ अधिकारी राई लामा गुरुङ थापा कार्की शर्मा सरल समीर विवेक साधना करुणा ममता सरिता आकाश चन्द्र चंद्र देव भारत सत्य धर्म कर्म यीशु येशू
मरियम यूसुफ दाऊद दानिय्येल रूत यूहन्ना पौलुस पतरस अमृत निर्मला गौरव संजय अजय मनोज আশা আলো জয় জয় বিজয় বিজয় প্রেম শান্তি কমল সুমন পূজা আনন্দ সাগর রবি তারা
মায়া মায়া মিতা স্বপ্ন স্বপন রতন মানিক নদী কবিতা রচনা বর্ষা দীপ কিরণ বিকাশ প্রকাশ হাসি খুশি মেঘ আকাশ সত্য দেব রানী রাজা রহমত বরকত ঈমান নূর নুর জীবন মুক্তি সুখ
চন্দ্র যীশু মরিয়ম রূত দায়ূদ যোহন পৌল ሰላም ብርሃን ተስፋ ፍቅር እምነት ደስታ ሙሉ በረከት ምስጋና ጸጋ ፀጋ ድል ጸሐይ ፀሐይ ወርቅ ሕይወት ህይወት ጌታ አማኑኤል ማርያም ኢየሱስ ዳዊት ዮሐንስ ጳውሎስ ጴጥሮስ ሩት ዳንኤል ሳሙኤል
ሙሴ ዮሴፍ ያዕቆብ አብርሃም ይስሐቅ ሰሎሞን แดง ดํา เล็ก ใหญ่ น้อย ฟ้า ฝน ดาว จันทร์ สมชาย สมหญิง ใจ แก้ว ทอง พร ชัย บุญ အေး လှ မောင် မ ကို ဦး ဒေါ် သန်း ဝင်း အောင် မြင့် ချစ်
သီတာ စိုး နှင်း ဖြူ နီ စန်း ထွန်း ခင် မိုး ကျော် ဇော် လင်း ဝေ နိုင် မင်း ဆန်း ထူး မြ 小明 小红 王 李 张 刘 陈 杨 黄 赵 吴 周 明 红 华 强 伟 芳 静 丽 军 平 爱 恩 光 望 信 福
$w$, E' \n'), '\s+') w on conflict do nothing;

insert into masked.word_lists (kind, word)
  select 'capital', w from regexp_split_to_table(btrim($w$
al ali ama ana aya bagus baik bayani bell best bibi bill black blanc bonne book books bright brother bueno campos case chance chase church claire claro cloud
cole constant cross daily dan das day desta dia dias don drew drive early elder field fields foot fuller gates glass good grand grant gray green grey hand hari
hawa head hope house iglesia iglesias juste justo kay lance lane lee lima little lock long lot love low made major mark marks marques max may muda pace page
pastor pena petit petite pool porter post power price read reader rey river roi rounds rudi safi said salt say short shukrani siku sister sita skip small song
speaker star strong su tim town train tree trip trust vale van wall walls white will win works worth yang yao
$w$, E' \n'), '\s+') w on conflict do nothing;

insert into masked.word_lists (kind, word)
  select 'title', w from regexp_split_to_table(btrim($w$
mr mrs ms miss mx dr doctor pastor pst rev reverend fr father bishop deacon elder prof professor sir madam madame monsieur mme mlle m bro brother sis sister
uncle aunt auntie mama mzee baba bwana bibi ndugu dada kaka mchungaji askofu mwalimu shemeji señor señora señorita sr sra srta don doña hermano hermana padre
senhor senhora seu dona irmão irmã frère soeur sœur pasteur père pak bapak ibu bu bang kak kuya ate mang aling श्री श्रीमती सुश्री डॉ पास्टर भाई बहन दीदी दाजु सर
মি মিসেস ডা পাস্টর ভাই আপা দিদি দাদা السيد السيدة الأستاذ الأستاذة الدكتور الدكتورة القس الأخ الأخت أخي أختي ወንድም እህት አቶ ወይዘሮ ወሮ ፓስተር ቄስ ዶክተር
$w$, E' \n'), '\s+') w on conflict do nothing;

insert into masked.word_lists (kind, word)
  select 'term', w from regexp_split_to_table(btrim($w$
langquest bible bibles testament gospels scripture scriptures aquifer fia sil luma transcelerator paratext usfm god lord spirit android iphone ipad ios ipados
samsung galaxy tecno infinix itel huawei xiaomi redmi oppo vivo realme nokia motorola pixel chrome safari firefox windows macos linux google apple play store
playstore whatsapp telegram bluetooth wi-fi wifi usb pdf sd gps apk id ok sim ota url http https wav mp3 mp4 m4a jpg png csv docx cc0 pin otp qr ram gb mb kb app
web beta english swahili kiswahili español français français português العربية arabic hindi bengali burmese nepali amharic indonesian tagalog hausa thai chinese
portuguese spanish monday tuesday wednesday thursday saturday january february march july september october november december lundi mardi mercredi jeudi vendredi
samedi dimanche lunes martes miércoles jueves viernes sábado hello hi hey thanks thank yes no sorry please merci bonjour salut hola gracias obrigado obrigada olá
oi habari jambo ndiyo hapana exodus leviticus deuteronomy psalm psalms proverbs ecclesiastes romans corinthians galatians ephesians philippians colossians
thessalonians hebrews i tv ui ai ot nt bsb kjv niv esv nlt lsg rvr
$w$, E' \n'), '\s+') w on conflict do nothing;

insert into masked.word_lists (kind, word)
  select 'counted', w from regexp_split_to_table(btrim($w$
time times day days hour hours minute minutes second seconds week weeks month months year years people persons person phone phones friend friends brother
brothers sister sisters kid kids child children old and-half of members member translators translator recordings recording files file fois jour jours heure
heures minutes semaine semaines mois an ans personnes téléphones enfants vez veces día días hora horas minuto minutos semana semanas mes meses año años personas
teléfonos hijos hijas dias ano anos pessoas telefones filhos siku saa dakika wiki mwezi miezi mwaka miaka watu simu watoto mara hari kali orang tahun bulan
minggu jam menit
$w$, E' \n'), '\s+') w on conflict do nothing;

insert into masked.word_lists (kind, word)
  select 'digit', w from regexp_split_to_table(btrim($w$
zero oh nought one two three four five six seven eight nine double triple plus zéro un deux trois quatre cinq sept huit neuf cero uno dos tres cuatro cinco seis
siete ocho nueve um dois três quatro sete oito nove sifuri moja mbili tatu nne tano sita saba nane tisa nol kosong satu dua tiga empat lima enam tujuh delapan
sembilan صفر واحد اثنان ثلاثة أربعة خمسة ستة سبعة ثمانية تسعة शून्य एक दो तीन चार पांच पाँच छह छः सात आठ नौ दुई पाँच नौ শূন্য এক দুই তিন চার পাঁচ ছয় সাত আট নয়
ዜሮ አንድ ሁለት ሦስት ሶስት አራት አምስት ስድስት ሰባት ስምንት ዘጠኝ
$w$, E' \n'), '\s+') w on conflict do nothing;

insert into masked.word_lists (kind, word)
  select 'joined', w from regexp_split_to_table(btrim($w$
s t re ll ve d m l j n c qu jusqu lorsqu puisqu quelqu presqu
$w$, E' \n'), '\s+') w on conflict do nothing;

insert into masked.word_lists (kind, word)
  select 'cue', w from regexp_split_to_table(btrim($w$
my name is
my name's
i am called
i'm called
sincerely
regards
je m'appelle
mon nom est
moi c'est
cordialement
me llamo
mi nombre es
atentamente
saludos
meu nome é
me chamo
chamo-me
atenciosamente
jina langu ni
naitwa
nama saya
saya bernama
ang pangalan ko ay
ako si
sunana
suna na
मेरा नाम
मेरो नाम
आमार नाम
আমার নাম
اسمي
أنا اسمي
اسمي هو
ስሜ
ကျွန်တော့်နာမည်
ကျွန်မနာမည်
ผมชื่อ
ฉันชื่อ
ดิฉันชื่อ
我叫
我的名字是
我是
$w$, E' \n'), '\n') w on conflict do nothing;

insert into masked.word_lists (kind, word)
  select 'book', w from regexp_split_to_table(btrim($w$
1 bitrus
1 chronicles
1 chroniques
1 corinthians
1 corinthiens
1 corintios
1 corinto
1 coríntios
1 crónicas
1 crônicas
1 jean
1 john
1 joão
1 juan
1 kings
1 korintiyawa
1 korintus
1 mambo ya nyakati
1 mga cronica
1 mga hari
1 pedro
1 peter
1 petro
1 petrus
1 pierre
1 raja-raja
1 reis
1 reyes
1 rois
1 sama'ila
1 samuel
1 samweli
1 sarakuna
1 tarihi
1 tasalonikawa
1 tawarikh
1 tesalonica
1 tesalonicenses
1 tesalonika
1 tessalonicenses
1 thessalonians
1 thessaloniciens
1 timoteo
1 timotheo
1 timothy
1 timothée
1 timoti
1 timotius
1 timóteo
1 wafalme
1 wakorintho
1 wathesalonike
1 yahaya
1 yohana
1 yohanes
1 इतिहास
1 कुरिन्थियों
1 तीमुथियुस
1 थिस्सलुनीकियों
1 पतरस
1 यूहन्ना
1 राजाओं
1 शमूएल
1 ซามูเอล
1 ทิโมธี
1 พงศาวดาร
1 พงศ์กษัตริย์
1 ยอห์น
1 เธสะโลนิกา
1 เปโตร
1 โครินธ์
1ኛ ሳሙኤል
1ኛ ቆሮንቶስ
1ኛ ተሰሎንቄ
1ኛ ነገሥት
1ኛ ዜና መዋዕል
1ኛ ዮሐንስ
1ኛ ጢሞቴዎስ
1ኛ ጴጥሮስ
2 bitrus
2 chronicles
2 chroniques
2 corinthians
2 corinthiens
2 corintios
2 corinto
2 coríntios
2 crónicas
2 crônicas
2 jean
2 john
2 joão
2 juan
2 kings
2 korintiyawa
2 korintus
2 mambo ya nyakati
2 mga cronica
2 mga hari
2 pedro
2 peter
2 petro
2 petrus
2 pierre
2 raja-raja
2 reis
2 reyes
2 rois
2 sama'ila
2 samuel
2 samweli
2 sarakuna
2 tarihi
2 tasalonikawa
2 tawarikh
2 tesalonica
2 tesalonicenses
2 tesalonika
2 tessalonicenses
2 thessalonians
2 thessaloniciens
2 timoteo
2 timotheo
2 timothy
2 timothée
2 timoti
2 timotius
2 timóteo
2 wafalme
2 wakorintho
2 wathesalonike
2 yahaya
2 yohana
2 yohanes
2 इतिहास
2 कुरिन्थियों
2 तीमुथियुस
2 थिस्सलुनीकियों
2 पतरस
2 यूहन्ना
2 राजाओं
2 शमूएल
2 ซามูเอล
2 ทิโมธี
2 พงศาวดาร
2 พงศ์กษัตริย์
2 ยอห์น
2 เธสะโลนิกา
2 เปโตร
2 โครินธ์
2ኛ ሳሙኤል
2ኛ ቆሮንቶስ
2ኛ ተሰሎንቄ
2ኛ ነገሥት
2ኛ ዜና መዋዕል
2ኛ ዮሐንስ
2ኛ ጢሞቴዎስ
2ኛ ጴጥሮስ
3 jean
3 john
3 joão
3 juan
3 yahaya
3 yohana
3 yohanes
3 यूहन्ना
3 ยอห์น
3ኛ ዮሐንስ
abdias
abdías
actes
acts
afisawa
ageu
aggée
amos
amosi
amsal
amós
apocalipse
apocalipsis
apocalypse
atos
awit ni solomon
ayub
ayuba
ayubu
ayyukan manzanni
bilangan
cantares
cantique des cantiques
colosas
colosenses
colossenses
colossians
colossiens
daniel
danieli
daniyel
deuteronomio
deuteronomy
deuteronômio
deutéronome
ecclesiastes
ecclésiaste
eclesiastes
eclesiastés
efesios
efeso
efesus
efésios
ephesians
esdras
esta
ester
esther
exode
exodo
exodus
ezekiel
ezekieli
ezekiyel
ezequiel
ezra
farawa
filemom
filemon
filemoni
filemón
filibiyawa
filimon
filipenses
filipi
filipos
firistoci
fitowa
galacia
galates
galatia
galatians
galatiyawa
genesis
genèse
gálatas
génesis
gênesis
habacuc
habacuque
habakkuk
habakuk
habakuki
hagai
hageo
haggai
hakim-hakim
hebreo
hebreos
hebreus
hebrews
hechos
hesabu
hosea
hébreux
ibrani
ibraniyawa
imamat
irmiya
isaiah
isaias
isaya
isaías
ishaya
jacques
james
jean
jeremiah
jeremias
jeremías
job
joel
john
jonah
jonas
jonás
joshua
joshuwa
josue
josué
joão
joël
juan
judas
jude
judges
jueces
juges
juízes
jérémie
jó
karin magana
kejadian
keluaran
kidung agung
kisah para rasul
kolose
kolosiyawa
kumbukumbu la torati
kutoka
lamentaciones
lamentations
lamentações
levitico
leviticus
levítico
littafin ƙidaya
luc
lucas
luka
lukas
luke
lévitique
mahukunta
mai hadishi
maimaitawar shari'a
makoki
malachi
malachie
malakai
malaki
malakias
malaquias
malaquías
maleakhi
mambo ya walawi
maombolezo
marc
marcos
mark
marko
markus
matendo ya mitume
mateo
mateus
mathayo
matius
matiyu
matthew
matthieu
mazmur
mga awit
mga bilang
mga gawa
mga hukom
mga kawikaan
mga panaghoy
mhubiri
micah
michée
mika
mikas
mikha
miqueas
miqueias
mithali
mwanzo
nahum
nahumu
nahúm
naum
neemias
nehemia
nehemiah
nehemias
nehemiya
nehemías
nombres
numbers
néhémie
números
obadia
obadiah
obadias
obadiya
obaja
oseas
oseias
osée
pahayag
pengkhotbah
philemon
philippians
philippiens
philémon
proverbes
proverbios
proverbs
provérbios
psalm
psalms
psaume
psaumes
ratapan
revelation
roma
romains
romanos
romans
romawa
ru'ya ta yohanna
rut
rute
ruth
ruthu
salmo
salmos
santiago
sefania
sofonias
sofonías
song of solomon
song of songs
sophonie
tiago
tite
tito
titus
ufunuo
ulangan
waamuzi
waebrania
waefeso
wafilipi
wagalatia
wahyu
wakolosai
warumi
waƙar waƙoƙi
wimbo ulio bora
yahaya
yahuza
yakobo
yakobus
yakubu
yehezkiel
yeremia
yesaya
yoel
yoeli
yohana
yohanes
yona
yoshua
yosua
yowel
yuda
yudas
yunus
yunusa
yusha'u
zabura
zaburi
zacarias
zacarías
zacharie
zafaniya
zakariya
zakharia
zechariah
zefanias
zefanya
zekaria
zephaniah
éphésiens
ésaïe
éxodo
ézéchiel
êxodo
أخبار الأيام الأول
أخبار الأيام الثاني
أستير
أعمال الرسل
أفسس
أيوب
إرميا
إشعياء
الأمثال
التثنية
التكوين
الجامعة
الخروج
الرؤيا
العبرانيين
العدد
القضاة
اللاويين
المزامير
الملوك الأول
الملوك الثاني
بطرس الأولى
بطرس الثانية
تسالونيكي الأولى
تسالونيكي الثانية
تيطس
تيموثاوس الأولى
تيموثاوس الثانية
حبقوق
حجي
حزقيال
دانيال
راعوث
رومية
زكريا
صفنيا
صموئيل الأول
صموئيل الثاني
عاموس
عزرا
عوبديا
غلاطية
فليمون
فيلبي
كورنثوس الأولى
كورنثوس الثانية
كولوسي
لوقا
متى
مراثي إرميا
مرقس
ملاخي
ميخا
ناحوم
نحميا
نشيد الأنشاد
هوشع
يشوع
يعقوب
يهوذا
يوئيل
يوحنا
يوحنا الأولى
يوحنا الثالثة
يوحنا الثانية
يونان
अय्यूब
आमोस
इजकिएल
इफिसियों
इब्रानियों
उत्पत्ति
उपदेशक
एज्रा
एफिसी
एस्तर
एस्तेर
ओबदिया
ओबद्याह
कलस्सी
कुलुस्सियों
गन्ती
गलातियों
गलाती
गिनती
जकरिया
जकर्याह
तीतस
तीतुस
दानिएल
दानिय्येल
नहूम
नहेम्याह
निर्गमन
नीतिवचन
न्यायकर्ता
न्यायियों
प्रकाश
प्रकाशितवाक्य
प्रस्थान
प्रेरित
प्रेरितों के काम
फिलिप्पियों
फिलिप्पी
फिलेमोन
भजन संहिता
भजनसंग्रह
मत्ती
मरकुस
मर्कूस
मलाकी
मीका
यर्मिया
यशायाह
यशैया
यहूदा
यहेजकेल
यहोशू
याकूब
यिर्मयाह
यूहन्ना
योएल
योना
रूत
रूथ
रोमियों
रोमी
लूका
लेवी
लैव्यव्यवस्था
विलाप
विलापगीत
व्यवस्था
व्यवस्थाविवरण
श्रेष्ठगीत
सपन्याह
सभोपदेशक
हबकूक
हबक्कूक
हाग्गै
हितोपदेश
हिब्रू
होशे
१ इतिहास
१ कोरिन्थी
१ तिमोथी
१ थिस्सलोनिकी
१ पत्रुस
१ यूहन्ना
१ राजा
१ शमूएल
२ इतिहास
२ कोरिन्थी
२ तिमोथी
२ थिस्सलोनिकी
२ पत्रुस
२ यूहन्ना
२ राजा
२ शमूएल
३ यूहन्ना
আদিপুস্তক
আমোষ
ইফিষীয়
ইব্রীয়
ইয়োব
ইষ্টের
ইষ্রা
উপদেশক
ওবদিয়
কলসীয়
গণনাপুস্তক
গালাতীয়
গীতসংহিতা
তীত
দানিয়েল
দ্বিতীয় বিবরণ
নহিমিয়
নহূম
পরমগীত
প্রকাশিত বাক্য
প্রেরিত
ফিলিপীয়
ফিলীমন
বিচারকর্তৃগণের বিবরণ
বিলাপ
মথি
মার্ক
মালাখি
মীখা
যাকোব
যাত্রাপুস্তক
যিরমিয়
যিশাইয়
যিহিষ্কেল
যিহূদা
যিহোশূয়
যোনা
যোয়েল
যোহন
রূতের বিবরণ
রোমীয়
লূক
লেবীয় পুস্তক
সখরিয়
সফনিয়
হগয়
হবক্কূক
হিতোপদেশ
হোশেয়
১ করিন্থীয়
১ তীমথিয়
১ থিষলনীকীয়
১ পিতর
১ বংশাবলি
১ যোহন
১ রাজাবলি
১ শমূয়েল
২ করিন্থীয়
২ তীমথিয়
২ থিষলনীকীয়
২ পিতর
২ বংশাবলি
২ যোহন
২ রাজাবলি
২ শমূয়েল
৩ যোহন
กันดารวิถี
กาลาเทีย
กิจการ
ดาเนียล
ทิตัส
นางรูธ
นาฮูม
ปฐมกาล
ปัญญาจารย์
ผู้วินิจฉัย
ฟีลิปปี
ฟีเลโมน
มัทธิว
มาระโก
มาลาคี
มีคาห์
ยอห์น
ยากอบ
ยูดา
ลูกา
วิวรณ์
สดุดี
สุภาษิต
อพยพ
อาโมส
อิสยาห์
ฮักกัย
ฮาบากุก
ฮีบรู
เฉลยธรรมบัญญัติ
เนหะมีย์
เพลงคร่ําครวญ
เพลงซาโลมอน
เยเรมีย์
เลวีนิติ
เศคาริยาห์
เศฟันยาห์
เอสรา
เอสเธอร์
เอเฟซัส
เอเสเคียล
โคโลสี
โยชูวา
โยนาห์
โยบ
โยเอล
โรม
โอบาดีห์
โฮเชยา
ကမ္ဘာဦးကျမ်း
ကောရိန္သုဩဝါဒစာ ဒုတိယစောင်
ကောရိန္သုဩဝါဒစာ ပထမစောင်
ကောလောသဲဩဝါဒစာ
ဂလာတိဩဝါဒစာ
ဆာလံကျမ်း
ဇာခရိအနာဂတ္တိကျမ်း
ဇေဖနိအနာဂတ္တိကျမ်း
တမန်တော်ဝတ္ထု
တရားဟောရာကျမ်း
တိတုဩဝါဒစာ
တိမောသေဩဝါဒစာ ဒုတိယစောင်
တိမောသေဩဝါဒစာ ပထမစောင်
တောလည်ရာကျမ်း
ထွက်မြောက်ရာကျမ်း
ဒေသနာကျမ်း
ဒံယေလအနာဂတ္တိကျမ်း
ဓမ္မရာဇဝင် စတုတ္ထစောင်
ဓမ္မရာဇဝင် တတိယစောင်
ဓမ္မရာဇဝင် ဒုတိယစောင်
ဓမ္မရာဇဝင် ပထမစောင်
နာဟုံအနာဂတ္တိကျမ်း
နေဟမိမှတ်စာ
ပေတရုဩဝါဒစာ ဒုတိယစောင်
ပေတရုဩဝါဒစာ ပထမစောင်
ဖိလိပ္ပိဩဝါဒစာ
ဖိလေမုန်ဩဝါဒစာ
ဗျာဒိတ်ကျမ်း
မာလခိအနာဂတ္တိကျမ်း
မိက္ခာအနာဂတ္တိကျမ်း
ယာကုပ်ဩဝါဒစာ
ယုဒဩဝါဒစာ
ယေဇကျေလအနာဂတ္တိကျမ်း
ယေရမိမြည်တမ်းစကား
ယေရမိအနာဂတ္တိကျမ်း
ယောနအနာဂတ္တိကျမ်း
ယောဘဝတ္ထု
ယောရှုမှတ်စာ
ယောလအနာဂတ္တိကျမ်း
ယောဟန်ဩဝါဒစာ တတိယစောင်
ယောဟန်ဩဝါဒစာ ဒုတိယစောင်
ယောဟန်ဩဝါဒစာ ပထမစောင်
ရာဇဝင်ချုပ် ဒုတိယစောင်
ရာဇဝင်ချုပ် ပထမစောင်
ရုသဝတ္ထု
ရောမဩဝါဒစာ
ရှင်မာကုခရစ်ဝင်
ရှင်မဿဲခရစ်ဝင်
ရှင်ယောဟန်ခရစ်ဝင်
ရှင်လုကာခရစ်ဝင်
ရှောလမုန်သီချင်း
ဝတ်ပြုရာကျမ်း
သက်သာလောနိတ်ဩဝါဒစာ ဒုတိယစောင်
သက်သာလောနိတ်ဩဝါဒစာ ပထမစောင်
သုတ္တံကျမ်း
သူကြီးမှတ်စာ
ဟဂ္ဂဲအနာဂတ္တိကျမ်း
ဟဗက္ကုတ်အနာဂတ္တိကျမ်း
ဟေဗြဲဩဝါဒစာ
ဟေရှာယအနာဂတ္တိကျမ်း
ဟောရှေအနာဂတ္တိကျမ်း
အာမုတ်အနာဂတ္တိကျမ်း
ဧဇရမှတ်စာ
ဧဖက်ဩဝါဒစာ
ဧသတာဝတ္ထု
ဩဗဒိအနာဂတ္တိကျမ်း
ሆሴዕ
ሉቃስ
ሐጌ
ሕዝቅኤል
መሳፍንት
መኃልየ መኃልይ ዘሰሎሞን
መክብብ
መዝሙረ ዳዊት
ሚልክያስ
ሚክያስ
ማርቆስ
ማቴዎስ
ምሳሌ
ሩት
ሮሜ
ሰቆቃው ኤርምያስ
ሶፎንያስ
ቆላስይስ
ቲቶ
ነህምያ
ናሆም
አሞጽ
አስቴር
አብድዩ
ኢሳይያስ
ኢያሱ
ኢዮብ
ኢዮኤል
ኤርምያስ
ኤፌሶን
ዕብራውያን
ዕንባቆም
ዕዝራ
ዘሌዋውያን
ዘኍልቍ
ዘካርያስ
ዘዳግም
ዘጸአት
ዘፍጥረት
የሐዋርያት ሥራ
የዮሐንስ ራእይ
ያዕቆብ
ይሁዳ
ዮሐንስ
ዮናስ
ዳንኤል
ገላትያ
ፊልሞና
ፊልጵስዩስ
以弗所书
以斯帖记
以斯拉记
以西结书
以赛亚书
传道书
但以理书
何西阿书
使徒行传
俄巴底亚书
出埃及记
列王纪上
列王纪下
创世记
利未记
加拉太书
历代志上
历代志下
启示录
哈巴谷书
哈该书
哥林多前书
哥林多后书
士师记
尼希米记
希伯来书
帖撒罗尼迦前书
帖撒罗尼迦后书
弥迦书
彼得前书
彼得后书
提多书
提摩太前书
提摩太后书
撒母耳记上
撒母耳记下
撒迦利亚书
歌罗西书
民数记
犹大书
玛拉基书
申命记
箴言
约书亚记
约伯记
约拿书
约珥书
约翰一书
约翰三书
约翰二书
约翰福音
罗马书
耶利米书
耶利米哀歌
腓利门书
腓立比书
西番雅书
诗篇
路加福音
路得记
那鸿书
阿摩司书
雅各书
雅歌
马可福音
马太福音
$w$, E' \n'), '\n') w on conflict do nothing;

revoke all on masked.known_words, masked.word_lists from public, anon, authenticated, claude_reader, agent_reader;
