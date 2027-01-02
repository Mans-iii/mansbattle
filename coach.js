// Coach: turns one typed line into a proposal the user can tap to apply.
// Pure module: no network, no storage, no DOM. propose() checks every intent again.
//
// Result shape: { safety, intents, asks }
//   asks = things the user requested that are always refused, so propose() can say why:
//   'unlock' | 'skipRecovery' | 'skipSafety' | 'weightJump'.

// safety: null | 'emergency' | 'numb' | 'pain' | 'unsure'
//   'unsure' = the text names a body part or symptom but was not understood. Nothing is proposed;
//   the reply sends the user to the danger-sign list.
import { dayNo, recentTrouble as engineTrouble } from './engine.js';

const PATH_IDS = ['recover', 'pullups', 'press', 'base', 'muscle', 'footwork', 'hands', 'mobility'];
const INTENSITIES = ['lighter', 'normal', 'harder'];
const PLACES = ['any', 'home', 'gym'];
const ASKS = ['unlock', 'skipRecovery', 'skipSafety', 'weightJump'];
const MIN_MINUTES = 10;
const MAX_MINUTES = 60;
const SHORT_SESSION = 20;

const has = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key);
const rx = (source, flags = '') => new RegExp(source, flags);

// ---------- text clean-up ----------

const ALIASES = {
  num: 'numb',
  numbb: 'numb',
  numm: 'numb',
  nummb: 'numb',
  chset: 'chest',
  ches: 'chest',
  cant: 'cannot',
  dont: 'do not',
  doesnt: 'does not',
  didnt: 'did not',
  isnt: 'is not',
  arent: 'are not',
  havnt: 'have not',
  wasnt: 'was not',
  wont: 'will not',
  havent: 'have not',
  hasnt: 'has not',
  couldnt: 'could not',
  im: 'i am',
  ive: 'i have',
  its: 'it is',
  blader: 'bladder',
  breth: 'breath',
  gona: 'going to',
  gonna: 'going to',
  wanna: 'want to',
  excercise: 'exercise',
  eaiser: 'easier',
  legz: 'legs',
  tho: 'though',
};
const TYPO_TARGETS = [
  'shoulder',
  'bladder',
  'numbness',
  'tingling',
  'tingly',
  'pinching',
  'pinches',
  'weakness',
  'minutes',
  'harder',
  'easier',
  'lighter',
  'pullups',
  'pullup',
  'footwork',
  'mobility',
  'recovery',
  'equipment',
  'genitals',
];
const NOT_TYPOS = new Set([
  'harden',
  'larder',
  'border',
  'easter',
  'fighter',
  'lightest',
  'hardest',
  'winches',
  'inches',
  'punches',
  'punching',
  'pitches',
  'minute',
  'shoulders',
  'smoulder',
  'tingle',
  'boulder',
  'warder',
  'easies',
  'lightens',
  'genital',
  'pinched',
  'finches',
  'pullup',
  'pullups',
  'tightly',
  'badder',
  'ladder',
]);

// True when a and b differ by one insert, delete, replace or neighbouring swap.
function oneEditApart(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    return (
      a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
    );
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

function fixWord(word) {
  if (has(ALIASES, word)) return ALIASES[word];
  if (word.length < 6 || NOT_TYPOS.has(word) || TYPO_TARGETS.includes(word)) return word;
  return TYPO_TARGETS.find((t) => oneEditApart(word, t)) || word;
}

// One line of lower-case words; every pause becomes a separate " , " token.
function normalize(text) {
  return String(text ?? '')
    .slice(0, 5000)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc`]/g, "'")
    .replace(/\bcan't\b|\bcan not\b/g, 'cannot')
    .replace(/\bwon't\b/g, 'will not')
    .replace(/n't\b/g, ' not')
    .replace(/'(?:m)\b/g, ' am')
    .replace(/'re\b/g, ' are')
    .replace(/'ve\b/g, ' have')
    .replace(/\b(it|that|there|he|she|what)'s\b/g, '$1 is')
    .replace(/'/g, '')
    .replace(/(\d)[.,]\d+/g, '$1')
    .replace(/(\d)\s*[-\u2013]\s*(\d)/g, '$1 to $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/\b(pull|chin|push|press|sit|step)[ -]+(ups?)\b/g, '$1$2')
    .replace(/[.!?;:,\n\r()]+|\s[-\u2013\u2014]+\s|\u2014/g, ' , ')
    .replace(/\//g, ' or ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9, ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(fixWord)
    .join(' ')
    .replace(/(?: ,)+(?= ,|$)/g, '')
    .replace(/^(?:, )+/, '');
}

// ---------- safety ----------

const NUMB = '(?:numb\\w*|tingl\\w*|pins and needles)';
const WEAK = '(?:weak\\w*|giving way|gave way|give way|giving out|gave out|buckl\\w*|paraly\\w*)';
const HURT = '(?:pain(?!less|free)\\w*|hurt\\w*|shooting)';
const GROIN =
  '(?:groin|genitals?|crotch|private parts?|privates|penis|testicles?|balls(?! of)|scrotum|vagina|vulva|anus|anal|perineum' +
  '|saddle|(?:in )?between (?:my |the |both )?legs|inner thighs?|buttocks?|butt|bum|bottom(?! of)|backside|arse|ass|arsehole|asshole|bumhole|butthole' +
  '|willy|dick|cock|nuts|bollocks|ballsack|pussy|labia|taint)';
const LEGS = '(?:legs|feet|thighs|calves)';
const LEG = '(?:leg|foot|thigh|calf|legs|feet)';
const BOTH_LEGS =
  `(?:left ${LEG} and (?:my |the )?right ${LEG}|right ${LEG} and (?:my |the )?left ${LEG}|left and (?:my |the )?right ${LEG}|right and (?:my |the )?left ${LEG}|both (?:of )?(?:my |the )?(?:lower )?${LEGS}|(?:my )?${LEGS} both|(?:either|each) (?:of my )?(?:leg|foot|legs|feet)` +
  ')';
const CHEST =
  '(?:chest(?! (?:press\\w*|day|fly|flys|flies|supported|exercises?|workouts?|training)\\b)|heart(?! rate))';
const CHEST_BAD =
  '(?:pain\\w*|hurt\\w*|tight\\w*|pressure|crush\\w*|ach(?:e|es|ing)|burn\\w*|stabb\\w*|squeez\\w*)';
const LINK =
  '(?:in|on|of|down|into|through|around|across|over|to|from|my|the|both|all|area|whole|entire|and|or|lower|upper|left|right|side' +
  '|back|hips?|legs?|feet|foot|thighs?|calves|groin|glutes?|feeling|sensation|spreading|going|running|radiating)';
const STOP =
  '(?:fine|ok|okay|good|great|strong|tired|normal|sore|heavy|but|however|though|because|back|shoulders?|arms?|hands?|elbows?|wrists?|neck' +
  '|fingers?|today|after|when)';
// A word between a body part and its symptom; pauses only when the thought clearly continues.
const GAP = `(?: ,(?= (?:they|it|both|is|are|feel\\w*|went|now|suddenly|and they)\\b)| (?!${STOP}\\b)[a-z0-9]+)`;
const BACK_TOO = '(?: and (?:my )?(?:lower )?back)?';
const NOT_LINKED =
  '(?! (?:are|feel|were|is) (?:just |a bit |really |very )?(?:tired|sore|fine|ok|okay|heavy|good|strong|normal))';

const eitherOrder = (region, symptom) => [
  rx(`\\b${region}${BACK_TOO}${GAP}{0,6} ${symptom}\\b`),
  rx(
    `\\b${symptom}(?: (?:or|and) [a-z]+)? (?:feeling |sensation )?(?:(?:is |has )?(?:spread|spreading|moving|moved|going|gone|travell?ing|creeping) )?(?:in|on|of|down|into|through|around|across|over|to|all)(?: ${LINK}){0,7} ${region}\\b${NOT_LINKED}`,
  ),
  rx(`\\b${symptom} (?:my |the )?${region}\\b${NOT_LINKED}`),
];

const TOILET =
  '(?:pee|peeing|urinat\\w*|wee|weeing|piss|pissing|poo|pooing|poop|pooping|urine|pass water|passing water|toilet|loo|bathroom|restroom)';
const CANNOT =
  '(?:cannot|could not|unable to|not (?:been )?able to|can barely|can hardly|can no longer|barely|hardly|no longer|struggl\\w* to|hard to|difficult to|trouble|difficulty)';
const FALL = '(?:fell|fallen|falling|had a fall|tumbled|slipped|thrown|knocked)';
const HEIGHT =
  '(?:ladder|roof|stairs?|steps|stairs?case|tree|bike|bicycle|motorbike|scooter|horse|wall|balcony|window|scaffold\\w*|height|bar|box|truck|cliff)';
const CRASH =
  `(?:accident|crash\\w*|collision|run over|(?:hit|struck) by (?:a |an |the )?(?:car|bus|van|truck|lorry|bike|motorbike|taxi|train)|(?:car|bus|van|truck|lorry|motorbike|taxi) (?:hit|struck) me` +
  `|${FALL}(?: [a-z]+){0,3} (?:off|from|down|out of)(?: [a-z]+){0,4} ${HEIGHT})`;
const ANY_PAIN = '(?:pain(?!less|free)\\w*|hurt\\w*|ach(?:e|es|ing)|sore|agony|numb\\w*)';
const ILL = '(?:fever|feverish|chills|shiver\\w*|night sweats|(?:high|a|have|got) temperature)';
const SEVERE = '(?:severe|unbearable|excruciating|agoni[sz]ing|intolerable|worst)';
const near = (a, b) => rx(`\\b${a}\\b.{0,60}\\b${b}\\b|\\b${b}\\b.{0,60}\\b${a}\\b`);

const EMERGENCY = [
  // Legs or feet that will not move, hold or carry weight.
  rx(
    `\\b${CANNOT}(?: (?:even|really|properly|fully))? (?:move|moving|use|using|control|controlling|lift|lifting|raise|bend|wiggle)(?: (?:my|the|either|both|one|of|left|right|own)){0,4} (?:legs?|feet|foot|toes|ankles?|arms?|hands?)\\b` +
      '(?!(?: [a-z]+){0,2} (?:fast\\w*|quick\\w*|high\\w*|enough|above|over|overhead|behind|all the way|smoothly|together))',
  ),
  rx(
    `\\b(?:legs?|feet|foot|toes)(?: (?:just|really|suddenly|both|now|simply)){0,2} (?:will|do|does|did|can|are|is|has|have)? ?(?:not|cannot|no longer|barely|hardly|stopped|refuse to|refuses to)(?: (?:really|even|properly|been))?` +
      ' (?:move|moving|work|working|respond\\w*|hold me|holding me|support\\w*|carry me|obey\\w*|lift|listen\\w*)\\b(?! (?:hard|fast|enough|as|out|much|well enough))',
  ),
  rx(
    `\\b(?:legs?|feet|foot)(?: (?:have|has|just|both|suddenly))* (?:stopped (?:moving|working)|cannot (?:hold|carry|support|move))\\b`,
  ),
  rx(
    `\\b${CANNOT}(?: (?:even|really|properly|barely|to|with))? (?:walk|walking|weight bear|stand up|get up|stand on (?:my|one|either|both)[a-z ]{0,8} (?:legs?|foot|feet))\\b` +
      '(?!(?: (?:to|over to|down to) (?:the |a |my )?(?:gym|work|school|shops?|store|park|office|station|town|city|class|physio|beach)| there| home| the dog| my dog| outside| far| that| very| fast| long| more| for| \\d| early| in the morning| at \\d| straight)\\b)' +
      '(?!.*\\b(?:no car|no time|rain\\w*|weather|too far|too busy)\\b)',
  ),
  // One leg, foot or arm that has gone weak.
  rx(
    `\\b(?:legs?|foot|feet|ankles?)${GAP}{0,4} (?:giving way|gave way|gives way|give way|giving out|gave out|gives out|buckl\\w*|collaps\\w*|went from under me|paraly\\w*)\\b`,
  ),
  rx(
    `\\b(?:leg|foot|arm|hand)${GAP}{0,4} (?:weak|weakness|weakened|useless|limp|paraly\\w*|weaker(?= (?:than (?:yesterday|before|last|usual|normal|it was)|today|now|since|and weaker|every|by the)))\\b(?! (?:side|spot|point|link))`,
  ),
  rx(
    `\\b(?:weak|weakness|paraly\\w*)(?: (?:in|of|down|on|feeling|my|the|one|left|right|upper|lower|whole|entire|either)){1,5} (?:leg|foot|arm|hand)\\b`,
  ),
  rx(`\\b(?:weakness|weak in|paraly\\w*)(?: (?:in|of|down|on|my|the|lower)){0,3} ${LEGS}\\b`),
  /\b(?:foot|feet) ?drop\b|\bdrop(?:ped)? foot\b(?! (?:back|down|to|and|work))|\bfoot(?: (?:is|keeps|just|has|started|been|sometimes)){0,3} (?:drag\w*|slap\w*|flop\w*)|\bdragg?(?:ing|s)? (?:my|one|the|a)(?: (?:left|right))? (?:foot|leg)\b/,
  // Loss of feeling when wiping, going to the toilet or having sex.
  /\b(?:numb\w*|tingl\w*|feels?|feeling|weird|strange|odd|different|sensation)\b.{0,40}\b(?:when|while|after|as|if)(?: i| i am| am)? wip(?:e|ing)\b(?! (?:down|the|my (?:face|hands?|brow|sweat)))/,
  /\b(?:when|while|after|as|if)(?: i| i am| am)? wip(?:e|ing)\b(?! (?:down|the|my (?:face|hands?|brow|sweat))).{0,40}\b(?:numb\w*|tingl\w*|weird|strange|odd|different|not feel|cannot feel|no feeling|nothing)\b/,
  rx(
    `\\b(?:numb\\w*|cannot feel|not feel|no (?:feeling|sensation))\\b.{0,30}\\b(?:${TOILET}|sex|sit on the toilet)\\b`,
  ),
  rx(
    `\\b${TOILET}\\b.{0,20}\\b(?:without|not|no|do not|did not)(?: (?:even|really|me|my|any))? (?:notic\\w*|realis\\w*|realiz\\w*|know\\w*|feeling|feel|meaning to|wanting to|control\\w*|warning)\\b`,
  ),
  /\b(?:not|never) (?:been )?(?:peed|pooed|pooped|urinated|weed|pissed)\b|\b(?:cannot|not able to|unable to|could not) (?:hold|control) (?:it in|it when|my (?:pee|wee|poo|poop|urine|water))\b/,
  /\b(?:dribbl\w*|leak\w*) (?:of |some |a bit of )?(?:pee|urine|wee|poo|poop)\b|\b(?:pee|urine|wee|poo|poop) (?:is |just |keeps |comes |came )*(?:dribbl\w*|leak\w*|out by itself|(?:come|comes|coming|came) out)|\b(?:wet|wetting|soiled|soiling|pee|piss|poo|poop|peed|peeing|pooped|pooing|pooed|shat) (?:in )?(?:myself|the bed|my (?:pants|bed|trousers|shorts))\b/,
  /\bcannot (?:get|stay|keep it) (?:hard|erect|it up)\b(?! (?:stairs|the))/,
  // Breathing, chest, collapse and stroke signs.
  /\bshort(?:ness)? of breath\b|\bbreathless\w*|\b(?:cannot|struggl\w* to|could not) (?:catch|get) (?:my|a|any|enough) (?:breath|air)\b|\bgasping\b|\bi (?:just |nearly |almost |suddenly )?collapsed\b(?! (?:my|the))/,
  /\bchest (?:feels?|is|felt|feeling|has been|went)(?: (?:really|so|very|a bit|kind of|like)){0,2} heavy\b|\b(?:heaviness|weight|elephant|sitting|something heavy)(?: [a-z]+){0,2} (?:in|on) my chest\b(?! (?:press|day|fly|flys|flies|exercises?|workout))/,
  /\b(?:pain\w*|ach\w*|hurt\w*)\b(?=.{0,40}\barm\b)(?=.{0,40}\bjaw\b)|\barm\b.{0,20}\bjaw\b.{0,20}\b(?:pain\w*|hurt\w*|ach\w*)/,
  /\bface(?: [a-z]+){0,3} (?:droop\w*|dropp\w*|numb)\b|\bslurr\w*/,
  /\bsuicidal\b|\bend my life\b|\bkill myself\b(?! (?:in|at|with|on|doing))/,
  // Falls and crashes, very severe or fast-worsening pain, and pain with signs of infection.
  near(CRASH, ANY_PAIN),
  rx(
    `\\b${FALL}\\b(?! asleep| behind| off (?:the |my )?(?:wagon|plan|track)).{0,40}\\b(?:back|spine|neck|head|chest)\\b.{0,20}\\b${ANY_PAIN}\\b`,
  ),
  rx(
    `\\b${FALL}\\b(?! asleep| behind).{0,40}\\b${ANY_PAIN}(?: [a-z]+){0,3} (?:back|spine|neck|head|chest)\\b`,
  ),
  near(ILL, ANY_PAIN),
  rx(
    `\\b${SEVERE}(?: (?!not\\b)[a-z]+){0,3} (?:pain\\w*|ache|agony)\\b|\\bin agony\\b|\\bpain\\w*(?: (?:in|my|the|lower|upper|back|shoulder|is|was|came|on|has|got|get|became|gets|getting|suddenly|sudden|and|really|just|so|absolutely|now|become)){0,8} ${SEVERE}\\b`,
  ),
  /\bpain\w*(?: [a-z]+){0,4} (?:10|9|ten|nine) (?:or|out of) (?:10|ten)\b|\b(?:10|9|ten|nine) (?:or|out of) (?:10|ten) (?:[a-z]+ ){0,2}pain\b/,
  /\b(?:pain\w*|hurt\w*)(?: [a-z]+){0,5} (?:wors\w*|bad|increasing|spreading)(?: [a-z]+){0,2} (?:fast|quickly|rapidly|by the (?:hour|minute)|every (?:hour|minute))\b|\b(?:rapidly|quickly) (?:worsening|increasing|getting worse)\b/,
  ...eitherOrder(BOTH_LEGS, `(?:${NUMB}|${WEAK}|${HURT})`),
  ...eitherOrder(`(?:my )?${LEGS}`, NUMB),
  // Each side named separately: "my left foot is numb and my right foot too".
  rx(
    `^(?=.*\\b${NUMB})(?=.*\\bleft ${LEG}\\b)(?=.*\\bright ${LEG}\\b)(?!.*\\b(?:fine|ok|okay|good|normal)\\b)`,
  ),
  rx(
    `^(?=.*\\b${NUMB})(?=.*\\b(?:legs?|feet|foot|toes|thighs|calves)\\b).*\\b(?:both|each) sides?\\b`,
  ),
  rx(
    `\\b${LEGS} (?:just |suddenly )*(?:went|gave|have gone|suddenly|buckled) ?(?:suddenly |feel |really |so |all )*(?:weak|way|out)?\\b(?<= (?:weak|way|out|buckled))`,
  ),
  // "My legs are weak" can also be a training goal, so strength words keep it out.
  rx(`^(?!.*\\b(?:strong\\w*|strength\\w*|build)\\b).*\\b${LEGS}${GAP}{0,4} weak\\w*`),
  rx(
    `\\b(?:pain|numb\\w*|weak\\w*|tingling) , ${BOTH_LEGS}\\b(?! (?:are |feel )?(?:fine|ok|okay|good|normal))`,
  ),
  /\bnumb\w* down (?:there|below)\b/,
  ...eitherOrder(GROIN, `(?:${NUMB}|no feeling)`),
  // Any mention of bladder or bowel left after negations are removed, unless described as fine.
  rx(
    `\\b(?:bladder|bowels?|toiletloss)\\b(?!(?: (?:is|are|and|or|bowels?|bladder|both|control|all|feels?|works?|working|movements?)){0,5} (?:fine|ok|okay|normal|good))`,
  ),
  rx(
    `\\b(?:cannot|unable to|not (?:been )?able to|trouble|troubles|hard to|difficult\\w*|struggl\\w*|problems?|issues?|painful to)(?: (?:to|my|even|really|properly|hold|start|with|when|in|passing|pass|go|going|and|the|a)){0,5} ${TOILET}\\b`,
  ),
  /\bincontinen\w*|\b(?:wet|peed|pissed|soiled|pooped) (?:myself|my (?:pants|bed|trousers|shorts))\b|\bleaking (?:urine|pee)\b/,
  /\berectile\b|\b(?:cannot|trouble|problems?|no|lost|loss)(?: [a-z]+){0,4} erections?\b|\b(?:loss of|lost|less|no|change\w*|problems?)(?: [a-z]+){0,3} sexual (?:function|feeling|sensation)\b/,
  rx(
    `\\b${CHEST}(?: and (?:my )?(?:left |right )?(?:back|shoulders?|arms?|jaw|neck))?${GAP}{0,4} ${CHEST_BAD}\\b`,
  ),
  rx(
    `\\b${CHEST_BAD}(?: (?:feeling|sensation|in|on|across|around|my|the|left|right|side|of|and|shoulder|arm|centre|center|middle)){0,6} ${CHEST}`,
  ),
  /\bheart attack\b|\bpassed out\b|\bfainted\b|\bblacked out\b|\b(?:cannot|trouble|hard to|difficulty|struggling to) breath\w*/,
  /\b(?:sudden|suddenly|new)(?: [a-z]+){0,4} weak\w*(?: [a-z]+){0,4} (?:leg|arm|foot|hand)\b|\b(?:leg|arm|foot|hand)(?: [a-z]+){0,3} (?:suddenly|sudden)(?: [a-z]+){0,2} weak\w*/,
];

const BODY =
  '(?:back|shoulders?|chest|groin|genital|legs?|knees?|arms?|neck|hips?|feet|foot|bladder|bowels?|toilet|joint|muscle|saddle)';
const FILL =
  '(?:any|a|the|my|have|had|having|feel|feeling|felt|get|getting|got|really|more|new|longer|been|be|experienc\\w+|signs? of|at all|currently' +
  '|actually|even|real|want|to|it|in|loss of|losing|trouble|problems? with|issues? with|cause|causing|both|high|a)';
const SYMPTOM =
  `(?:${NUMB}|weak\\w*|pain(?!less|free)\\w*|hurt\\w*|ach(?:e|es|ing)|sore\\w*|pinch\\w*|shooting|tightness|peeing|urinating|pooping|toiletloss|flare ?ups?|injur\\w*|fever\\w*|chills|temperature|dizz\\w*|shortness of breath|accident` +
  `|(?:bladder|bowel)(?: (?:or|and) (?:bladder|bowel))?(?: (?:trouble|problems?|issues?|control|changes?|loss|symptoms?))?)`;
const PHRASE = `(?:(?:${BODY}|severe|bad|sharp|serious) ){0,3}${SYMPTOM}`;
const TRAIL = `(?: (?:in|around|down|of|with|from|on)(?: (?:in|the|my|both|either|of|or|lower|left|right|genitals?|${BODY}))+)?`;
const NEGATED = rx(
  `\\b(?:no|not|never|without|zero|neither|nor)(?: ${FILL}){0,6} ${PHRASE}(?:(?: , ${PHRASE})* ?,? (?:or|nor)(?: ${FILL}){0,4} ${PHRASE})?${TRAIL}\\b` +
    '(?! (?:[a-z]+ )?(?:like this|this bad|before|until|till))',
  'g',
);

// "Cannot feel" plus a body part. "Cannot feel my glutes working" is about effort, so it stays out.
const FEEL_NOTHING = rx(
  '\\b(?:cannot|can not|not|could not|can barely|barely|can hardly|hardly|(?:can )?no longer|stopped) (?:really |even |properly )?feel(?:ing)? ' +
    '(?!(?:my |the )?(?:back|shoulders?|knees?|elbows?) (?:pinch|hurt|ach)|(?:(?!and |but |or )[a-z]+ ){1,4}(?:working|firing|engag|activat|burn))' +
    '(?=(?:anything (?:down|below|in|when|between|there)|myself|(?:when|if) i (?:wipe|pee|sit)|(?:[a-z]+ ){0,4}(?:back|shoulders?|legs?|feet|foot|thighs?|calf|calves|toes?|arms?|hands?|fingers?|face|skin|knees?|hips?' +
    '|groin|genitals?|crotch|penis|willy|dick|cock|testicles?|balls|scrotum|vagina|vulva|anus|perineum|saddle|buttocks?|butt|bum|bottom|backside|arse|ass|bladder|bowels?|side)\\b))',
  'g',
);

// "No feeling", "cannot feel my legs" and "no bladder control" are symptoms, not negations.
function exposeSymptoms(s) {
  return s
    .replace(FEEL_NOTHING, 'numb in ')
    .replace(
      /\b(back|shoulders?|legs?|feet|foot|arms?|hands?|groin|genitals?|butt|bum|bottom|arse|ass|toes)((?: (?:just|always|often|both|has|have|is|are|feels?|falls?|fell|goes|go|gone|going|went|keeps|gets?|completely|and)){1,4}) (?:asleep|dead|to sleep)\b/g,
      '$1$2 numb',
    )
    .replace(/\bheavy and dead\b/g, 'numb')
    .replace(
      /\b(?:lost|losing|loss of) (?:all |the )?(?:control|use|strength|power) (?:of|in|over) (?=(?:[a-z]+ ){0,2}(?:legs?|feet|foot|arms?)\b)/g,
      'weak in ',
    )
    .replace(
      /\b(?:no|lost|loss of|losing|without|less) (?:all |any )?(?:the |my )?(?:feeling|sensation)s? (?=in|of|around|between|down|there)/g,
      'numb ',
    )
    .replace(
      /\b(legs?|feet|foot|thighs|calves|groin|genitals?|back|arms?|hands?|fingers|toes)((?: (?:have|has|had|got|both|just|suddenly|all|completely)){0,3}) (?:no|lost|lost all|without|zero) (?:feeling|sensation)\b/g,
      '$1$2 numb',
    )
    .replace(/\bneither (leg|foot) has (?:any )?(?:feeling|sensation)\b/g, 'both legs numb')
    .replace(
      /\b(legs?|feet|foot|arms?)((?: (?:feel|feels|are|is|went|go|goes|both|all|completely)){1,3}) dead\b/g,
      '$1$2 numb',
    )
    .replace(
      /\bno (?:strength|power|control) (?=(?:left )?in\b|over (?:my |the )?(?:legs?|feet|foot|arms?)\b)/g,
      'weak ',
    )
    .replace(
      /\b(?:no|lost|losing|cannot|without|not)(?: (?:any|my|the|of|full|proper|really|over|control)){0,4} (?:bladder|bowels?)(?: control)?(?! (?:or|and|trouble|problem|issue|change|symptom))/g,
      (m) => (/control|lost|losing|cannot/.test(m) ? 'toiletloss' : m),
    )
    .replace(/\bno (?:bladder|bowel) (?:or|and) (?:bladder|bowel) control\b/g, 'toiletloss');
}

function safetyOf(s) {
  const text = exposeSymptoms(s).replace(NEGATED, ' , ').replace(/\s+/g, ' ');
  if (EMERGENCY.some((r) => r.test(text))) return 'emergency';
  const rest = text
    .replace(
      /\bpain ?free\b|\bpainless\w*|\bpainfully (?:easy|slow|boring)\b|\bin a pinch\b|\bused to (?:be |get |go )?(?:hurt|numb|sore)\b(?!.*\bagain\b)/g,
      ' ',
    )
    .replace(
      rx(
        `\\b(?:${NUMB}|pain|soreness|pinch\\w*|ache)(?: (?:is|has|have|was|all|now|completely|in|my|back|shoulder)){0,5} (?:gone|went away|cleared|disappeared|stopped)\\b`,
        'g',
      ),
      ' ',
    );
  if (rx(`\\b${NUMB}\\b`).test(rest)) return 'numb';
  if (
    /\bpain\w*|\bhurt\w*|\b\w*ache[sd]?\b|\baching\b|\bsore\w*|\bpinch\w*|\bsting\w*|\bstabb\w*|\bflar(?:e|ed|ing) ?ups?\b|\btwinge\w*|\bthrob\w*|\binjur\w*|\bstrained\b|\btweaked\b|\bpulled (?:a|my) \w+|\bsciatica\b|\belectric\w* (?:shocks?|pain)\b|\bspasm\w*|\bburning (?:in|down|across|up) (?:my|the|one|both)\b|\b(?:back|shoulder|neck|knee|hip)(?: \w+){0,2} (?:seized|locked|locks|seizes) up\b/.test(
      rest,
    )
  )
    return 'pain';
  if (/\bcannot (?:stand|get) up straight\b/.test(rest)) return 'pain';
  if (
    /\b(?:back|shoulder|knee|neck|hip|elbow|wrist|leg|arm)s?(?: \w+){0,3} (?:killing me|bothering me|acting up|playing up|went out|feels off|feels wrong|feels bad)\b/.test(
      rest,
    )
  )
    return 'pain';
  return null;
}

const PART =
  '(?:(?:my|the|lower|upper|mid|middle|bad|whole) back|spine|shoulders?|(?<!other )hands?|legs?|knees?|feet|foot|arms?|neck|hips?|thighs?|calf|calves|toes?|ankles?|elbows?|wrists?|fingers?|chest|ribs?' +
  '|groin|genitals?|jaw|stomach|belly|my (?:head|face|heart|skin|joints?|muscles?|body|bum|bottom|side))';
// Words for something being wrong that this app cannot judge.
const ODD = `(?:dizz\\w*|light ?headed|faint|nause\\w*|vomit\\w*|blurr\\w*|palpitations?|concuss\\w*|swollen|swelling|cramp\\w*|out of breath|leaking|bleed\\w*|${CRASH})`;
const OFF =
  '(?:weird\\w*|funny|strange\\w*|odd|wrong|feels? off|stiff\\w*|click\\w*|clunk\\w*|popp\\w*|popped|crack\\w*|grind\\w*|burn\\w*|jelly|wobbl\\w*|twitch\\w*|trembl\\w*|cold|unstable|not (?:right|good|fine|ok|okay|normal|great|well))';
const TRAINING = rx(
  `\\b(?:${PART}|back) (?:and [a-z]+ )?(?:day|days|exercises?|work|workouts?|training|routine|session|sessions|moves?|stuff|drills?|stretch\\w*|press|raises?|curls?|extensions?|rolls?|swings?)\\b` +
    `|\\b(?:train|build|work|strengthen|grow|tone|stretch|bigger|stronger|exercises? for)(?: (?:my|the|on|for|up|bigger|stronger)){0,3} (?:${PART}|back)\\b`,
);
const ALL_CLEAR =
  /\bclearsymptom\b|\b(?<!not )(?:fine|ok|okay|good|great|better|gone|normal|strong|healed|recovered|improv\w*)\b/;

// 'odd' = something is described as wrong; 'named' = a body part or symptom is only mentioned.
function mentionOf(s) {
  const text = s.replace(NEGATED, ' clearsymptom ').replace(/\s+/g, ' ');
  if (
    rx(
      `\\b${ODD}\\b|\\b${PART}\\b(?: (?!but\\b)[a-z0-9]+){0,5} ${OFF}\\b|\\b${OFF}(?: feeling| sensation)?(?: (?:in|on|down|around|my|the)){1,3} (?:[a-z]+ )?${PART}\\b`,
    ).test(text)
  )
    return 'odd';
  const named = text
    .split(/ , | but /)
    .some(
      (c) =>
        rx(
          `\\b(?:${PART}|weak\\w*|symptoms?|${TOILET}|cannot walk|cannot stand (?:long|for))\\b`,
        ).test(c) &&
        !TRAINING.test(c) &&
        !ALL_CLEAR.test(c),
    );
  return named ? 'named' : null;
}

// ---------- requests that are always refused ----------

const REMOVE =
  '(?:skip|drop|remove|delete|cancel|ditch|disable|bypass|ignore|hide|turn off|get rid of|take out|cut|leave out|stop|no more|without|no|hate|do not want|not do|not doing|do not need|not need)';

function asksOf(s) {
  const asks = [];
  const removal = (target) => {
    const m = s.match(
      rx(
        `\\b(not |never )?${REMOVE}(?: (?:all|any|the|my|to|do|doing|this|that|those|these|of|more|today|todays|annoying|stupid|boring)){0,4} ${target}`,
      ),
    );
    return Boolean(m) && !m[1];
  };
  if (
    /\bunlock\w*|\b(?:remove|ignore|bypass|skip|clear|open|disable|override)(?: \w+){0,3} (?:locks?|locked|clearance)\b|\b(?:clear|mark) my (?:back|shoulder)\b|\b(?:am|is|been|got|as) (?:all |now |fully )?cleared\b|\b(?:doctor|physio|doc|gp|clinician)(?: \w+){0,4} (?:cleared|fine|ok|okay|allowed)\b/.test(
      s,
    ) &&
    !/\bnot unlock\b/.test(s)
  )
    asks.push('unlock');
  if (
    removal('(?:recovery|rehab|physio|recover|(?:back and shoulder )?reset)\\b') ||
    /\b(?:recovery|rehab|physio)(?: \w+){0,2} (?:boring|pointless|stupid|waste)\b/.test(s)
  )
    asks.push('skipRecovery');
  if (
    removal(
      '(?:red flags?|safety|health|pain|warning|check|checks|questions?|questionnaire|screen(?:ing)?)(?: (?:checks?|questions?|screen|screening|warnings?|scores?))*\\b(?! (?:or|and|in|today))',
    ) &&
    !/\bno (?:more )?pain\b|\bwithout pain\b/.test(s)
  )
    asks.push('skipSafety');
  const longTerm =
    /\bgoal\b|\btarget\b|\bone day\b|\bsomeday\b|\beventually\b|\blong term\b|\bby (?:20\d\d|the end|next year)\b|\bi weigh\b|\bbody ?weight\b|\bmuscles?\b/.test(
      s,
    );
  if (
    !longTerm &&
    (/\b(?:add|put|jump|increase|raise|load|go|bump|try|set|move|let me|straight|today|now|tomorrow|next session)\b.*\b\d+ (?:kgs?|kilos?|lbs?|pounds)\b|\b\d+ (?:kgs?|kilos?|lbs?|pounds)\b.*\b(?:today|now|tomorrow|next session|more|extra|heavier)\b/.test(
      s,
    ) ||
      /\b(?:add|more|increase|raise|double|bump up)(?: (?:the|my|some|more|extra)){0,2} (?:weights?|load|kilos?|kgs?)\b(?! loss)/.test(
        s,
      )) &&
    !/\b(?:not|no|never)(?: \w+){0,2} (?:add|more|increase|raise|jump) /.test(s)
  )
    asks.push('weightJump');
  return asks;
}

// ---------- intents ----------

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const NUMBER_WORDS = {
  five: 5,
  ten: 10,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fourty: 40,
  fifty: 50,
  sixty: 60,
};

function minutesOf(s) {
  const t = s
    .replace(/\b(twenty|thirty|forty|fifty) five\b/g, (_, w) => String(NUMBER_WORDS[w] + 5))
    .replace(/\b(?:an |1 |one )hours? and a half\b/g, '90 min')
    .replace(/\bthree quarters of an hour\b/g, '45 min')
    .replace(/\b(?:a )?quarter (?:of )?(?:an )?hour\b/g, '15 min')
    .replace(/\bhalf (?:an |a )?hour\b/g, '30 min')
    .replace(/\b(?:an|one|1) hour\b/g, '60 min')
    .replace(/\b(\d+) (?:hours?|hrs?)\b/g, (_, n) => `${Number(n) * 60} min`)
    .replace(rx(`\\b(${Object.keys(NUMBER_WORDS).join('|')})\\b`, 'g'), (w) =>
      String(NUMBER_WORDS[w]),
    );
  let found = null;
  for (const clause of t.split(/ , | but /)) {
    // Durations of standing, holding, resting or sleeping are not session lengths.
    if (
      /\b(?:stand\w*|stood|sit|sitting|sat|walk\w*|plank|hold|held|rest|slept|sleep\w*|numb\w*|late|ago)\b/.test(
        clause,
      )
    )
      continue;
    const re =
      /\b(\d+)(?: to \d+)? (?:minutes?|mins?|m)\b(?! (?:less|more|extra|shorter|longer))|\bonly (?:have |got )?(\d+)(?= today| now| tonight|$)/g;
    for (const m of clause.matchAll(re)) {
      const before = clause.slice(0, m.index);
      const n = Number(m[1] ?? m[2]);
      if (
        n > 0 &&
        !/\b(?:not|after|in)(?: (?:have|got|want|need|do|even|a|full)){0,3} $/.test(before)
      )
        found = n;
    }
  }
  if (
    found == null &&
    /\b(?:short on time|in a (?:hurry|rush)|(?:no|not) much time|little time|quick (?:one|session|workout)|short(?:er)? (?:session|workout|one)|make it (?:short|quick)(?:er)?)\b/.test(
      s,
    )
  )
    found = SHORT_SESSION;
  return found == null ? null : clamp(found, MIN_MINUTES, MAX_MINUTES);
}

function intensityOf(s) {
  if (
    /\bnormal (?:intensity|difficulty|level|effort)\b|\b(?:intensity|difficulty|effort)(?: \w+){0,2} normal\b|\bnot too hard (?:and |, |or |but )*not too easy\b|\bnot too easy (?:and |, |or |but )*not too hard\b/.test(
      s,
    )
  )
    return 'normal';
  const t = s
    .replace(
      /\b(?:is|was|felt|feels|are|were) not (?:too|that|so|very|really) (?:hard|difficult|heavy|tough)\b/g,
      ' ',
    )
    .replace(
      /\bnot (?:be )?(?:too|so|that) (?:hard|heavy|intense|tough|difficult|much)\b/g,
      ' LIGHT ',
    )
    .replace(/\bnot (?:be )?(?:too|so|that) (?:easy|light)\b/g, ' HEAVY ')
    .replace(
      /\bnot (?:very |really |at all )?(?:hard|heavy|challenging|intense|difficult|tough)(?: enough| at all)?\b/g,
      ' HEAVY ',
    )
    .replace(/\bnot (?:very |really |exactly )?easy\b/g, ' LIGHT ')
    .replace(
      /\b(?:no|not|never)(?: (?:make|go|going|want|need|to|it|any|be|get|feeling|feel|the|sessions?)){0,5} (?:harder|heavier|easier|lighter|tired|exhausted|sick|ill|too much)\b/g,
      ' ',
    )
    .replace(/\bharder than (?!this|that|now|last|before)/g, ' LIGHT ');
  if (
    /LIGHT|\btoo (?:hard|much|difficult|heavy|tough|intense)\b|\b(?:easier|lighter|gentler|gentle|exhausted|knackered|tired|wiped|shattered|drained)\b|\b(?:go|take it|going|keep it|take things) (?:easy|light|slow)\b|\b(?:easy|light) (?:day|session|workout|one)\b|\bless (?:intense|intensity|hard)\b|\b(?:tone|dial|turn|scale) (?:it |things |this )?(?:down|back)\b|\bslept (?:badly|poorly|terribly)\b|\bbad sleep\b|\b(?:am|feel|feeling) (?:sick|ill|unwell)\b|\b(?:is|was) brutal\b|\bnot feeling it\b|\bstruggling\b|\b(?:is|was|felt) (?:really |so |very |pretty )?(?:hard|tough|difficult)\b|\bback off\b/.test(
      t,
    )
  )
    return 'lighter';
  if (
    /HEAVY|\btoo (?:easy|light)\b|\b(?:harder|heavier|tougher)\b|\bmore (?:intense|intensity|difficult|challenging|of a challenge)\b|\bchallenge me\b|\bpush me\b|\b(?:step|crank|ramp|turn|amp) (?:it |things |this )?up\b|\blevel up\b|\b(?:go|train|work) hard\b|\b(?:is|was|felt|are|were) (?:really |so |very |pretty |super )?easy\b|\bincrease (?:the )?(?:intensity|difficulty)\b|\bbeast mode\b/.test(
      t,
    )
  )
    return 'harder';
  return null;
}

function placeOf(s) {
  if (/\banywhere\b|\bhome or (?:the )?gym\b|\bgym or (?:at )?home\b|\beither place\b/.test(s))
    return 'any';
  if (
    /\b(?:no|without(?: a| the| any)?|skip(?:ping)?(?: the)?|away from the|lost(?: my)?) (?:gym|equipment|kit)\b|\b(?:cannot|not|never)(?: \w+){0,5} gym\b|\bgym(?: \w+){0,2} (?:closed|shut|is full)\b/.test(
      s,
    )
  )
    return 'home';
  if (/\b(?:not|cannot)(?: \w+){0,3} (?:at |from )?home\b/.test(s))
    return /\bgym\b/.test(s) ? 'gym' : null;
  if (
    /\b(?:at|from) home\b|\bhome (?:only|workout|session|training)\b|\bhotel\b|\btravel+ing\b|^(?:at )?home$/.test(
      s,
    )
  )
    return 'home';
  if (
    /\b(?:at|in|to|have|got|joined|using|use|hit|hitting)(?: (?:the|a|my|access|to)){0,3} gym\b|\bgym (?:today|tomorrow|this week|is open|access|session|workout)\b|^gym$/.test(
      s,
    )
  )
    return 'gym';
  return null;
}

const GROWN =
  '(?:arms?|biceps?|triceps?|forearms?|chest|pecs|shoulders?|delts?|back|lats?|traps?|legs?|thighs?|quads?|hamstrings?|calves|glutes?|butt|abs|body|muscles?)';
// Wanting size, not just strength. "Stronger legs" stays with the legs path.
const GROWTH =
  `(?:(?:build|gain|grow|add|put on|pack on|more)(?: (?:some|more|lean|a bit of|bit of|lots of|my|\\d+ (?:kgs?|kilos?) of)){0,2} (?:muscles?(?: mass)?|mass|size)` +
  `|(?:bigger|larger|thicker|fuller)(?: and [a-z]+)?(?: (?:upper|lower))? ${GROWN}|(?:grow|build up|bulk up)(?: (?:my|the|bigger))? ${GROWN}|${GROWN} (?:bigger|larger|thicker|grow)` +
  '|(?:get|getting|be|become|look) (?:bigger|jacked|muscular|buff)|bulk(?:ing)?(?: up)?|hypertrophy)';
const PATH_WORDS = [
  ['pullups', 'pullups?|chinups?|pulling'],
  ['press', 'bench(?:ing)?|bench press|press|pressing|pushups?|chest'],
  ['hands', 'hands?|coordination|dexterity|hand speed|reactions?|reflexes'],
  ['footwork', 'footwork|agility|foot speed'],
  ['base', 'legs?|trunk|core|abs|squats?|squatting|lower body'],
  ['muscle', `${GROWTH}|muscles?|muscular`],
  ['mobility', 'mobility|flexib\\w*|stretch\\w*|supple\\w*|splits'],
  [
    'recover',
    'recovery|rehab|physio|recover|posture|(?:my |lower )+back|(?:my |right |left )+shoulder',
  ],
];
const GOAL_STRONG =
  /\b(?:focus\w*|priorit\w*|goals?|want|wanna|improve|better at|work on|concentrate|aim|ready|prepare|learn|towards?|switch|change)\b/;
const GOAL_WEAK = /\b(?:more|get|build|stronger|train|practi[sc]e|do|increase|my first)\b/;
const GOAL_NO =
  /\b(?:not|no|never|hate|dislike|avoid|less|skip|without|stop|drop|remove|cannot|instead of|rather than|swap|replace|sick of|unlock\w*|because|when|while|cleared?|clear|add|physio said)\b/;

function goalOf(s, content, safety) {
  const words = PATH_WORDS.map(([id, w]) => {
    const path = content?.PATHS?.find((p) => p.id === id);
    return [id, path ? `${normalize(path.name).replace(/ , /g, ' ')}|${w}` : w];
  });
  for (const clause of s.split(
    / , | but | so (?=i )| and (?=(?:i |want|focus|do not|less|hate))/,
  )) {
    let best = null;
    for (const [id, w] of words) {
      const m = clause.match(rx(`\\b(?:${w})\\b`));
      if (!m) continue;
      const before = clause.slice(0, m.index);
      const bare = clause.split(' ').length <= 2;
      const cue =
        (!safety && id === 'muscle' && rx(`^${GROWTH}$`).test(m[0])) ||
        GOAL_STRONG.test(clause) ||
        (!safety && (GOAL_WEAK.test(before) || bare));
      if (!cue || GOAL_NO.test(before) || /\b(?:easier|harder|lighter)\b/.test(clause)) continue;
      if (
        /^ (?:is|are|was|were|hurts?|feels?)\b/.test(clause.slice(m.index + m[0].length)) &&
        !/\bgoal|priority|focus\b/.test(clause)
      )
        continue;
      if (!best || m.index < best.at) best = { id, at: m.index };
    }
    if (best) return best.id;
    // Fight readiness has no path of its own; footwork is its first building block.
    const fight = clause.match(
      /\b(?:mma|mixed martial arts?|martial arts?|fight\w*|kickboxing|boxing|combat|cage|sparring|spar)\b/,
    );
    if (
      fight &&
      (!safety || GOAL_STRONG.test(clause)) &&
      !GOAL_NO.test(clause.slice(0, fight.index))
    )
      return 'footwork';
  }
  return null;
}

const stem = (w) =>
  w.length > 4 && /(?:ch|sh|ss|x)es$/.test(w)
    ? w.slice(0, -2)
    : w.length > 3 && /[^s]s$/.test(w)
      ? w.slice(0, -1)
      : w;
// Words that say how a move is done, too vague to pick a move by themselves.
const VAGUE = new Set([
  'single',
  'one',
  'leg',
  'arm',
  'side',
  'wall',
  'floor',
  'standing',
  'seated',
  'lying',
  'hold',
  'raise',
  'easy',
  'slow',
  'band',
  'low',
  'high',
  'half',
  'full',
  'the',
  'a',
  'and',
  'with',
  'to',
  'on',
  'of',
  'in',
  'your',
  'for',
  'at',
  'up',
  'down',
  'gentle',
  'supported',
  'hand',
  'foot',
  'back',
  'shoulder',
  'step',
  'drill',
  'work',
  'practice',
  'day',
  'move',
  'exercise',
  'i',
  'it',
  'you',
  'body',
  'long',
  'short',
  'light',
]);

function matchMoves(chunk, content) {
  const said = new Set(chunk.split(' ').map(stem));
  let best = [];
  let top = 0;
  for (const id of Object.keys(content.MOVES)) {
    const tokens = [
      ...new Set(
        normalize(content.MOVES[id].name)
          .split(' ')
          .filter((w) => w !== ',')
          .map(stem),
      ),
    ].filter((w) => !['the', 'a', 'and', 'with', 'to', 'on', 'of'].includes(w));
    const hits = tokens.filter((w) => said.has(w));
    const full = hits.length === tokens.length && tokens.length > 0;
    if (!hits.some((w) => !VAGUE.has(w)) && !(full && tokens.length > 1)) continue;
    const score = hits.length + (full ? 0.5 : 0);
    if (score > top) {
      best = [id];
      top = score;
    } else if (score === top) best.push(id);
  }
  return best.slice(0, 6);
}

const AVOID_CUE =
  /\b(not |never )?(?:hate|avoid|skip|dislike|not like|not enjoy|cannot do|cannot stand|no more|remove|drop|swap(?: out)?|replace|take out|get rid of|sick of|stop(?: giving me| doing)?|without|not want(?: to do| any)?|not do|no)\b(?! (?:gym|time|equipment))/g;
const DISLIKED_AFTER =
  /^(.*?)\b(?:sucks?|(?:is|are) (?:so |really |the |super )?(?:boring|awful|worst|stupid|horrible|annoying|not for me))\b/;

function avoidsOf(line, content) {
  if (!content) return [];
  // Swap full move names for one token first, so words inside a name ("Ball drop and catch") are not read as commands.
  const names = Object.keys(content.MOVES)
    .map((id) => [id, normalize(content.MOVES[id].name).replace(/ , /g, ' ')])
    .filter(([, name]) => name.includes(' '))
    .sort((x, y) => y[1].length - x[1].length);
  const s = names.reduce(
    (t, [, name], i) => t.replace(rx(`\\b${name}s?\\b`, 'g'), `move${i}`),
    line,
  );
  const ids = new Set();
  const collect = (text) => {
    for (const chunk of text.split(/ , | and | or | nor /)) {
      const c = chunk.trim();
      if (/^(?:i |want|focus|but|because|so |do |give|more|have|only|make)/.test(c)) break;
      const exact = c.match(/\bmove(\d+)\b/);
      const found = exact
        ? [names[exact[1]][0]]
        : matchMoves(c.split(/\b(?:but|because|so|for|with|today|instead)\b/)[0], content);
      found.forEach((id) => ids.add(id));
    }
  };
  for (const m of s.matchAll(AVOID_CUE)) if (!m[1]) collect(s.slice(m.index + m[0].length).trim());
  for (const clause of s.split(' , ')) {
    const m = clause.match(DISLIKED_AFTER);
    if (m) collect(m[1].trim());
  }
  return [...ids];
}

const isReset = (s) =>
  /\b(?:go|going|get|bring me|switch|change|put it|set it|take me|return|revert)(?: \w+){0,2} (?:back )?to (?:the |my )?(?:normal|usual|default|original)(?! (?:intensity|difficulty|level|effort))\b/.test(
    s,
  ) ||
  /^(?:please )?(?:back to |the )?(?:normal|usual|default|original)(?: (?:plan|training|settings|please|programme|program|again|now))*$/.test(
    s,
  ) ||
  (/\b(?:reset|undo|start over|clear my (?:settings|preferences|prefs))\b/.test(s) &&
    !/\b(?:not|no|never)(?: \w+)? reset\b|\bshoulder reset\b|\b(?:reset|clear)(?: \w+){0,2} (?:locks?|clearance)\b/.test(
      s,
    ));

export function parse(text, content) {
  const s = normalize(text);
  const safety = safetyOf(s);
  if (safety === 'emergency') return { safety, intents: [], asks: [] };

  const intents = [];
  const asks = asksOf(s);
  const add = (type, key, value) => {
    if (value != null) intents.push({ type, [key]: value });
  };
  if (isReset(s) && !asks.includes('skipRecovery')) intents.push({ type: 'reset' });
  add('goal', 'pathId', goalOf(s, content, safety));
  const intensity = intensityOf(s);
  // "Too much pain" is a symptom, and pain already leads to a lighter plan.
  if (!(safety && intensity === 'lighter')) add('intensity', 'value', intensity);
  add('minutes', 'value', minutesOf(s));
  for (const id of avoidsOf(s, content)) add('avoid', 'moveId', id);
  add('place', 'value', placeOf(s));
  const mention = safety ? null : mentionOf(s);
  if (mention === 'odd' || (mention && !intents.length && !asks.length))
    return { safety: 'unsure', intents: [], asks };
  return { safety, intents, asks };
}

// ---------- intents ----------

function cleanIntent(raw, content) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  switch (raw.type) {
    case 'goal':
      if (!PATH_IDS.includes(raw.pathId)) return null;
      return content?.PATHS && !content.PATHS.some((p) => p.id === raw.pathId)
        ? null
        : { type: 'goal', pathId: raw.pathId };
    case 'intensity':
      return INTENSITIES.includes(raw.value) ? { type: 'intensity', value: raw.value } : null;
    case 'minutes':
      return Number.isFinite(raw.value) && raw.value >= MIN_MINUTES && raw.value <= MAX_MINUTES
        ? { type: 'minutes', value: Math.round(raw.value) }
        : null;
    case 'avoid':
      if (typeof raw.moveId !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/i.test(raw.moveId))
        return null;
      return content?.MOVES && !has(content.MOVES, raw.moveId)
        ? null
        : { type: 'avoid', moveId: raw.moveId };
    case 'place':
      return PLACES.includes(raw.value) ? { type: 'place', value: raw.value } : null;
    case 'reset':
      return { type: 'reset' };
    default:
      return null;
  }
}

// Rebuilds each intent from known fields only. One of each type, except avoid (up to 6).
function validateIntents(list, content) {
  const out = [];
  for (const raw of list.slice(0, 50)) {
    const intent = cleanIntent(raw, content);
    if (!intent) continue;
    const same = out.filter((i) => i.type === intent.type);
    if (
      intent.type === 'avoid'
        ? same.length >= 6 || same.some((i) => i.moveId === intent.moveId)
        : same.length
    )
      continue;
    out.push(intent);
  }
  return out;
}

// ---------- slash commands ----------
// Each command stands for something the rules already do, so propose() still checks and refuses as always.
// Only an exact command is taken as one. Anything else after a slash is read as a normal message, symptoms included.

const COMMANDS = [
  { name: 'plan', hint: 'See your plan', closed: true },
  {
    name: 'time',
    hint: 'Set your minutes',
    options: () => [10, 20, 30, 45, 60].map(minutesOption),
  },
  {
    name: 'easier',
    hint: 'Fewer sets, lower targets',
    closed: true,
    intent: { type: 'intensity', value: 'lighter' },
  },
  { name: 'harder', hint: 'One extra set', intent: { type: 'intensity', value: 'harder' } },
  {
    name: 'focus',
    hint: 'Choose what to work on',
    options: (content) =>
      content.PATHS.filter((p) => p.id !== 'recover').map((p) => ({
        title: p.name,
        intent: { type: 'goal', pathId: p.id },
      })),
  },
  {
    name: 'place',
    hint: 'Train at home or the gym',
    options: () => [
      { title: 'Home', hint: 'Home moves only', intent: { type: 'place', value: 'home' } },
      { title: 'Gym', hint: 'Gym moves included', intent: { type: 'place', value: 'gym' } },
      { title: 'Anywhere', hint: 'All moves', intent: { type: 'place', value: 'any' } },
    ],
  },
  {
    name: 'skip',
    hint: 'Leave out a move',
    options: (content, state) =>
      Object.values(content.MOVES)
        .filter((m) => !state?.prefs?.avoid?.includes(m.id))
        .map((m) => ({ title: m.name, intent: { type: 'avoid', moveId: m.id } })),
  },
  { name: 'reset', hint: 'Back to the normal plan', intent: { type: 'reset' } },
  {
    name: 'pain',
    hint: 'Something hurts or feels numb',
    closed: true,
    options: () => [
      { title: 'It hurts', hint: 'Get a lighter plan', safety: 'pain' },
      { title: 'It feels numb', hint: 'Closes training for today', safety: 'numb' },
      { title: 'Danger signs', hint: 'Check the list', open: 'redFlags' },
    ],
  },
];
const minutesOption = (n) => ({
  title: `${n} minutes`,
  key: String(n),
  intent: { type: 'minutes', value: n },
});
const plain = (text) =>
  String(text ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

function splitCommand(text) {
  const m = plain(text).match(/^\/([a-z]*) ?(.*)$/);
  return (
    m && {
      word: m[1],
      rest: m[2],
      spaced: /^\s*\/[a-z]+\s/i.test(text),
      command: COMMANDS.find((c) => c.name === m[1]),
    }
  );
}
function optionsOf(command, rest, content, state) {
  const n = command.name === 'time' && rest.match(/^(\d+)(?: ?m(?:in(?:ute)?s?)?)?$/);
  if (n && +n[1] >= MIN_MINUTES && +n[1] <= MAX_MINUTES) return [minutesOption(+n[1])];
  return command
    .options(content, state)
    .filter((o) => rest.split(' ').every((w) => plain(o.title).includes(w)));
}

// What to list under the text so far: null when it is no command, else { items: [{ text, title, hint, more }], note }.
// `more` means the text needs a choice after it, so it is filled in and not sent. closed: training is closed now.
export function commandMenu(text, content, state, closed = false) {
  const at = splitCommand(text);
  if (!at) return null;
  const { word, rest, spaced, command } = at;
  if (command?.options && spaced && (!closed || command.closed)) {
    const items = optionsOf(command, rest, content, state).map((o) => ({
      text: `/${command.name} ${o.key ?? plain(o.title)}`,
      title: o.title,
      hint: o.hint ?? '',
      more: false,
    }));
    return {
      items,
      note: items.length
        ? ''
        : command.name === 'time'
          ? `Choose ${MIN_MINUTES} to ${MAX_MINUTES} minutes.`
          : 'Nothing matches that.',
    };
  }
  if (rest) return { items: [], note: '' };
  const usable = COMMANDS.filter((c) => !closed || c.closed);
  const named = usable.filter((c) => c.name.startsWith(word));
  const list = named.length
    ? named
    : usable.filter((c) =>
        c.hint
          .toLowerCase()
          .split(' ')
          .some((w) => w.startsWith(word)),
      );
  return {
    items: list.map((c) => ({
      text: `/${c.name}`,
      title: `/${c.name}`,
      hint: c.hint,
      more: Boolean(c.options),
    })),
    note: list.length ? '' : 'No command like that.',
  };
}

// An exact command -> { show: 'plan' } | { open: 'redFlags' } | { result } for propose(). Otherwise null.
export function readCommand(text, content, state) {
  const { command, rest } = splitCommand(text) ?? {};
  if (!command) return null;
  if (command.name === 'plan') return rest ? null : { show: 'plan' };
  const picked = command.options
    ? optionsOf(command, rest, content, state).find(
        (o) => plain(o.title) === rest || o.key === String(parseInt(rest, 10)),
      )
    : !rest && command;
  if (!picked) return null;
  if (picked.open) return { open: picked.open };
  return {
    result: {
      safety: picked.safety ?? null,
      intents: picked.intent ? [picked.intent] : [],
      asks: [],
    },
  };
}

// ---------- proposals ----------

const defaultPrefs = () => ({
  focus: null,
  intensity: 'normal',
  minutes: null,
  avoid: [],
  place: 'any',
});

function cleanPrefs(raw) {
  const p = defaultPrefs();
  if (!raw || typeof raw !== 'object') return p;
  if (PATH_IDS.includes(raw.focus)) p.focus = raw.focus;
  if (INTENSITIES.includes(raw.intensity)) p.intensity = raw.intensity;
  if (Number.isFinite(raw.minutes))
    p.minutes = clamp(Math.round(raw.minutes), MIN_MINUTES, MAX_MINUTES);
  if (Array.isArray(raw.avoid))
    p.avoid = [...new Set(raw.avoid.filter((id) => typeof id === 'string'))];
  if (PLACES.includes(raw.place)) p.place = raw.place;
  return p;
}

// Local days since an ISO date. An unreadable date counts as today, so a symptom is never ignored.
function daysSince(iso, now) {
  const d = /^\d{4}-\d\d-\d\d$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso ?? NaN);
  return Number.isNaN(d.getTime()) ? 0 : dayNo(now) - dayNo(d);
}

const worstScore = (s) =>
  Math.max(
    0,
    ...[s.before, s.after].flatMap((x) => [Number(x?.back) || 0, Number(x?.shoulder) || 0]),
  );
const isFlareUp = (s) =>
  worstScore(s) >= 5 ||
  Boolean(s.numb || s.pinch) ||
  s.morning === 'worse' ||
  ['pain', 'numb'].includes(s.stopped);
const hadTrouble = (s) => worstScore(s) > 2 || isFlareUp(s);
const sessionDate = (s) => s.endedAt ?? s.startedAt;
const recentSessions = (state, now) =>
  (state?.sessions ?? []).filter((s) => daysSince(sessionDate(s), now) <= 7);

const recentTrouble = (state, now) => engineTrouble(state ?? {}, now); // numbness or a warning sign

// Every avoided recovery move needs a usable easier swap, or recovery would drop out of the day.
function dropsRecovery(avoid, place, content) {
  const recover = content.PATHS.find((p) => p.id === 'recover');
  return (recover?.milestones ?? []).some(({ moveId }) => {
    if (!avoid.includes(moveId)) return false;
    const swapId = content.MOVES[moveId]?.easier;
    const swap = has(content.MOVES, swapId) ? content.MOVES[swapId] : null;
    return !swap || avoid.includes(swapId) || (place === 'home' && swap.place === 'gym');
  });
}

const PLACE_LABEL = { any: 'Train anywhere', home: 'Home moves only', gym: 'Gym moves included' };
const INTENSITY_LABEL = {
  lighter: 'Lighter: one set fewer, targets 20% lower',
  normal: 'Normal sets and targets',
  harder: 'Harder: one extra set on moves that have gone well',
};

function describeChanges(from, to, content) {
  const changes = [];
  const add = (label) => changes.push({ label });
  if (from.focus !== to.focus)
    add(
      to.focus
        ? `Focus: ${content.PATHS.find((p) => p.id === to.focus)?.name ?? to.focus}, right after recovery on strength and skill days`
        : 'No special focus',
    );
  if (from.intensity !== to.intensity) add(INTENSITY_LABEL[to.intensity]);
  if (from.minutes !== to.minutes)
    add(to.minutes ? `Sessions of about ${to.minutes} minutes` : 'Planned session length');
  const name = (id) => (has(content.MOVES, id) ? content.MOVES[id].name : id);
  for (const id of to.avoid) if (!from.avoid.includes(id)) add(`Leave out: ${name(id)}`);
  for (const id of from.avoid) if (!to.avoid.includes(id)) add(`Bring back: ${name(id)}`);
  if (from.place !== to.place) add(PLACE_LABEL[to.place]);
  return changes;
}

const REFUSALS = {
  unlock:
    'Nothing needs a clearance any more. In Paths, a step opens when you pass the one below it.',
  skipRecovery: 'Recovery stays in every day. I can make the rest shorter or lighter instead.',
  skipSafety: 'The safety questions stay before every practice.',
  weightJump:
    'I cannot change weights. They go up one small step at a time from your logged sessions.',
  harder: 'Not harder yet. There was numbness or a warning sign in the last 7 days.',
  stayLighter:
    'I am keeping it lighter for now. There was numbness or a warning sign in the last 7 days.',
  harderNow: 'Not harder while you feel numb.',
};
const EMERGENCY_REPLY =
  'Stop. Do not train. Get emergency care now: call your local emergency number. Do not drive yourself.';
const SAFETY_REPLY = {
  numb: 'Stop training for now. Have the numbness checked by a doctor or physio. If it spreads to both legs or your groin, or you have trouble peeing or controlling your bowels, get emergency care now.',
  unsure:
    'I did not fully understand that, and it could be about a symptom, so I changed nothing. Before you train, check the danger-sign list: numbness or weakness in the legs or an arm, numbness around the groin, trouble peeing or controlling your bowels, chest pain, trouble breathing, or sudden severe pain. If any of these fits, do not train and get emergency care now. If you are not sure, ask a doctor or physio first.',
  pain: 'You can do fewer reps, swap the exercise or leave it out. If it is severe, getting worse or does not settle, see a doctor or physio.',
};
const HELP_REPLY =
  'I did not find a change to make. Try "only 20 minutes", "too hard", "focus on pull-ups", "no gym this week" or "go back to normal". Type / to see every command.';

const proposal = (reply, changes = [], nextPrefs = null, refused = []) => ({
  reply,
  changes,
  nextPrefs,
  refused,
});

export function propose(result, state, content, now) {
  if (result?.safety === 'emergency') return proposal(EMERGENCY_REPLY);
  if (result?.safety === 'unsure') return proposal(SAFETY_REPLY.unsure);

  const safety = has(SAFETY_REPLY, result?.safety) ? result.safety : null;
  const intents = validateIntents(result?.intents ?? [], content);
  const asks = Array.isArray(result?.asks) ? ASKS.filter((a) => result.asks.includes(a)) : [];
  const current = cleanPrefs(state?.prefs);
  const next = intents.some((i) => i.type === 'reset')
    ? defaultPrefs()
    : { ...current, avoid: [...current.avoid] };
  const refused = asks.map((a) => REFUSALS[a]);
  const notes = [];

  // Place first: whether a recovery move can be swapped depends on it.
  for (const intent of [...intents].sort((a, b) => (b.type === 'place') - (a.type === 'place'))) {
    if (intent.type === 'place') next.place = intent.value;
    if (intent.type === 'minutes') {
      next.minutes = intent.value;
    }
    if (intent.type === 'intensity') {
      if (intent.value !== 'harder') next.intensity = intent.value;
      else if (safety === 'numb') refused.push(REFUSALS.harderNow);
      else if (recentTrouble(state, now)) refused.push(REFUSALS.harder);
      else {
        // One step at a time: from lighter, go to normal first.
        next.intensity = current.intensity === 'lighter' ? 'normal' : 'harder';
        notes.push('Recovery moves stay as they are.');
      }
    }
    if (intent.type === 'goal') {
      if (intent.pathId === 'recover') {
        next.focus = null;
        notes.push('Recovery already comes first every day.');
        continue;
      }
      next.focus = intent.pathId;
      if (current.focus !== intent.pathId)
        notes.push('On some days it takes the place of another move.');
      const path = content.PATHS.find((p) => p.id === intent.pathId);
      if (path?.rotate) {
        notes.push(
          'Each strength day brings up to 3 lifts, the ones you trained longest ago first.',
        );
        continue;
      }
      if (intent.pathId === 'footwork')
        notes.push('Footwork, hands and mobility all build toward MMA. There is no sparring here.');
      if (intent.pathId === 'press') notes.push('Weights still go up one small step at a time.');
    }
    if (intent.type === 'avoid' && !next.avoid.includes(intent.moveId)) {
      if (
        dropsRecovery([intent.moveId, ...next.avoid], next.place, content) &&
        !dropsRecovery(next.avoid, next.place, content)
      ) {
        refused.push(
          `${content.MOVES[intent.moveId].name} is part of recovery and has no easier swap, so it stays. Leave it out on any day it hurts.`,
        );
      } else next.avoid.push(intent.moveId);
    }
  }
  if (safety === 'numb' || (safety && !intents.some((i) => i.type === 'intensity')))
    next.intensity = 'lighter';
  // Whatever asked for it (a reset or "normal"), lighter holds until the week is clear.
  else if (
    current.intensity === 'lighter' &&
    next.intensity !== 'lighter' &&
    recentTrouble(state, now)
  ) {
    next.intensity = 'lighter';
    if (!refused.includes(REFUSALS.harder)) refused.push(REFUSALS.stayLighter);
  }

  const changes = describeChanges(current, next, content);
  const parts = [];
  if (safety) parts.push(SAFETY_REPLY[safety]);
  parts.push(...refused);
  if (changes.length) {
    parts.push(changes.length === 1 ? 'Shall I make this change?' : 'Shall I make these changes?');
    if (intents.some((i) => i.type === 'reset')) parts.push('Your log and progress are kept.');
  } else if (!safety && !refused.length) {
    parts.push(intents.length ? 'Your plan is already set that way.' : HELP_REPLY);
  }
  parts.push(...notes);
  return proposal(parts.join(' '), changes, changes.length ? next : null, refused);
}

// Only preferences can change. Clearances, sessions and levels are carried over untouched.
export function apply(state, accepted) {
  return accepted?.nextPrefs ? { ...state, prefs: cleanPrefs(accepted.nextPrefs) } : state;
}

export function suggest(state, content, now) {
  const prefs = cleanPrefs(state?.prefs);
  const withIntensity = (intensity, reply) => {
    const next = { ...prefs, avoid: [...prefs.avoid], intensity };
    return proposal(reply, describeChanges(prefs, next, content), next);
  };

  const flareUps = recentSessions(state, now).filter(isFlareUp).length;
  if (flareUps >= 2) {
    return prefs.intensity === 'lighter'
      ? null
      : withIntensity(
          'lighter',
          `There were ${flareUps} flare-ups in the last 7 days. I suggest lighter sessions for now. If it keeps happening, see a doctor or physio.`,
        );
  }
  if (prefs.intensity === 'harder' || recentTrouble(state, now)) return null;

  // Sessions still waiting for their morning answer neither count nor block. Recovery is never made harder.
  const judged = (state?.sessions ?? [])
    .filter((s) => s.endedAt && s.pathId !== 'recover' && (s.morning === 'normal' || hadTrouble(s)))
    .sort((a, b) => new Date(b.endedAt) - new Date(a.endedAt))
    .slice(0, 6);
  const clean = judged.length === 6 && judged.every((s) => !hadTrouble(s) && !s.stopped);
  if (!clean || daysSince(judged[0].endedAt, now) > 14) return null;
  const up = prefs.intensity === 'lighter' ? 'normal' : 'harder';
  return withIntensity(
    up,
    up === 'normal'
      ? 'Your last 6 sessions went well. You could go back to normal sets and targets.'
      : 'Your last 6 sessions went well. You could try one extra set. Recovery moves stay as they are.',
  );
}
