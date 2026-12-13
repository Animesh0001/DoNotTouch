// Level definitions. Levels are data: each one names a challenge type (shared/challenges)
// plus its parameters and copy, so new levels can be added here without touching either
// game engine. Levels 1–10 are the original rounds; 11–15 are the new challenge types.
import { getChallenge } from "./challenges/index.js";
import { TIERS } from "./scoring.js";

const COLORS4 = [
  { id: "red", color: "red", label: "RED" },
  { id: "blue", color: "blue", label: "BLUE" },
  { id: "green", color: "green", label: "GREEN" },
  { id: "yellow", color: "yellow", label: "YELLOW" }
];
const ALL_BUT = (id) => COLORS4.map((c) => c.id).filter((c) => c !== id);

export const LEVELS = [
  {
    number: 1, tier: "easy", type: "choice", seconds: 10,
    text: { type: "FORBIDDEN BUTTON", kicker: "YOUR FIRST TEST", title: "DO NOT", highlight: "PRESS RED.", sub: "The red button is forbidden. Follow the instruction." },
    intro: { title: "HOW IT WORKS", body: "Read the instruction. Press the right button before the timer runs out. Wrong presses cost a life." },
    params: { buttons: COLORS4, shuffle: true, correct: ALL_BUT("red"), solution: "ANY BUTTON EXCEPT RED",
      messages: { correct: "GOOD INSTINCT. RED WAS THE TRAP.", wrong: "YOU PRESSED RED. ELIMINATED" } }
  },
  {
    number: 2, tier: "easy", type: "choice", seconds: 9,
    text: { type: "COLOR CONFUSION", kicker: "EYES ON THE SCREEN", title: "PRESS", highlight: "BLUE.", sub: "Choose the blue button. Don't let the labels fool you." },
    params: { buttons: COLORS4, correct: ["blue"], solution: "BLUE", messages: { correct: "CLEAN HIT.", wrong: "WRONG COLOR." } }
  },
  {
    number: 3, tier: "easy", type: "signal", seconds: 8,
    text: { type: "PATIENCE TEST", kicker: "HOLD YOUR NERVE", title: "WAIT FOR", highlight: "GREEN.", sub: "Do not click until the green signal appears." },
    intro: { title: "NEW: PATIENCE", body: "Some rounds have a signal. Press before it appears and it counts as a mistake." },
    params: { signalAt: 2200, initial: { color: "red", label: "WAIT…" }, signal: { color: "green", label: "GO!" },
      messages: { early: "TOO EARLY. PATIENCE IS A SKILL.", correct: "PERFECT TIMING." } }
  },
  {
    number: 4, tier: "easy", type: "choice", seconds: 9,
    text: { type: "COLOR CONFUSION", kicker: "READ THE WHOLE THING", title: "DON'T PRESS", highlight: "YELLOW.", sub: "Choose any button except yellow." },
    params: { buttons: COLORS4, correct: ALL_BUT("yellow"), solution: "ANY BUTTON EXCEPT YELLOW",
      messages: { correct: "NICE. YOU AVOIDED THE TRAP.", wrong: "THAT WAS THE FORBIDDEN COLOR." } }
  },
  {
    number: 5, tier: "easy", type: "choice", seconds: 5,
    text: { type: "REFLEX CHECK", kicker: "TRUST YOUR TIMING", title: "PRESS", highlight: "GREEN NOW.", sub: "The green signal is live. React before time runs out." },
    params: { buttons: [{ id: "green", color: "green", label: "PRESS NOW" }, { id: "red", color: "red", label: "NOT THIS" }], correct: ["green"], solution: "GREEN",
      messages: { correct: "FAST AND ACCURATE.", wrong: "DISTRACTION GOT YOU." } }
  },
  {
    number: 6, tier: "medium", type: "choice", seconds: 10,
    text: { type: "MIND TRICK", kicker: "SLOW DOWN", title: "PRESS THE", highlight: "WRONG COLOR.", sub: "The instruction is a trick. One button's word doesn't match its color. Press that one." },
    intro: { title: "NEW: MIND TRICKS", body: "From here on the words can lie. Look at what a button IS, not what it SAYS." },
    params: { buttons: COLORS4, mismatch: "green", correct: ["green"], solution: "THE GREEN BUTTON (ITS WORD WAS WRONG)",
      messages: { correct: "YOU SAW THROUGH THE TRICK.", wrong: "THE WORDS GOT YOU." } }
  },
  {
    number: 7, tier: "medium", type: "signal", seconds: 9,
    text: { type: "PATIENCE TEST", kicker: "DON'T GET FOOLED", title: "NOT YET.", highlight: "WAIT…", sub: "The screen will tell you when. Ignore the decoy." },
    params: { signalAt: 3000, initial: { color: "green", label: "GO!" }, signal: { color: "blue", label: "NOW!" },
      messages: { early: "THAT WAS A DECOY.", correct: "YOU WAITED FOR THE REAL SIGNAL." } }
  },
  {
    number: 8, tier: "medium", type: "choice", seconds: 9,
    text: { type: "COLOR CONFUSION", kicker: "ONE SIMPLE RULE", title: "PRESS", highlight: "ANYTHING BUT RED.", sub: "One color is off limits. Choose carefully." },
    params: { buttons: COLORS4, correct: ALL_BUT("red"), solution: "ANY BUTTON EXCEPT RED",
      messages: { correct: "NICE. YOU AVOIDED THE TRAP.", wrong: "THAT WAS THE FORBIDDEN COLOR." } }
  },
  {
    number: 9, tier: "medium", type: "choice", seconds: 5,
    text: { type: "REFLEX CHECK", kicker: "FINAL STRETCH", title: "PRESS", highlight: "BLUE NOW.", sub: "Find blue. No second chances." },
    params: { buttons: [{ id: "blue", color: "blue", label: "PRESS NOW" }, { id: "yellow", color: "yellow", label: "DISTRACTION" }], correct: ["blue"], solution: "BLUE",
      messages: { correct: "BULLSEYE.", wrong: "DISTRACTION GOT YOU." } }
  },
  {
    number: 10, tier: "medium", type: "choice", seconds: 7,
    text: { type: "RESTRAINT TEST", kicker: "THE LAST CHANCE", title: "DO NOT", highlight: "PRESS ANYTHING.", sub: "The only winning move is to leave the buttons alone." },
    intro: { title: "NEW: RESTRAINT", body: "Sometimes the only winning move is to do nothing at all. Let the timer run out." },
    params: { buttons: [{ id: "dont", color: "red", label: "DON'T" }, { id: "press", color: "green", label: "PRESS" }], correct: [], timeoutCorrect: true, solution: "DON'T PRESS ANYTHING",
      messages: { correct: "", wrong: "YOU COULDN'T RESIST.", timeout: "NERVES OF STEEL. HANDS OFF." } }
  },
  {
    number: 11, tier: "hard", type: "sequence",
    text: { type: "MEMORY TRAP", kicker: "WATCH CLOSELY", title: "MEMORISE", highlight: "THE SEQUENCE.", sub: "Watch the pads flash, then repeat the colours in order." },
    intro: { title: "NEW: MEMORY TRAP", body: "Colours flash in a sequence, then disappear. Tap them back in the same order. One slip and it's a mistake." },
    params: { length: 4, stepMs: 650, inputBaseMs: 3500 }
  },
  {
    number: 12, tier: "hard", type: "opposite", seconds: 8,
    text: { type: "REVERSE PSYCHOLOGY", kicker: "DO THE OPPOSITE", title: "", highlight: "", sub: "Two buttons. Whatever the instruction says, do the OPPOSITE." },
    intro: { title: "NEW: REVERSE PSYCHOLOGY", body: "Two buttons. Work out what the instruction literally tells you to press, then press the OTHER one." },
    params: {}
  },
  {
    number: 13, tier: "hard", type: "signal",
    text: { type: "LIGHTNING REFLEX", kicker: "FASTEST FINGER", title: "WAIT FOR GREEN.", highlight: "THEN STRIKE.", sub: "Early clicks are mistakes. Faster reactions earn up to 150 bonus points." },
    intro: { title: "NEW: LIGHTNING REFLEX", body: "The signal comes at a random moment. Hit it the instant it turns GREEN. Anything earlier is a mistake." },
    params: { signalRange: [1500, 4800], windowMs: 2500, reactionScoring: true,
      initial: { color: "red", label: "WAIT FOR IT…" }, fakeOut: { color: "yellow", label: "STEADY…" }, signal: { color: "green", label: "NOW!" },
      messages: { early: "TOO EARLY. JUMPED THE GUN.", correct: "LIGHTNING.", timeout: "TOO SLOW. THE SIGNAL CAME AND WENT." } }
  },
  {
    number: 14, tier: "hard", type: "alerts",
    text: { type: "FAKE ALERT", kicker: "TRUST NOTHING", title: "ONLY THE", highlight: "REAL ALERT.", sub: "Press only the RED tile that says ALERT. Every other alert is fake." },
    intro: { title: "NEW: FAKE ALERT", body: "Warnings pop up all over the grid. Only a RED tile reading ALERT is genuine. Tapping a fake is a mistake." },
    params: { windowMs: 4200 }
  },
  {
    number: 15, tier: "extreme", type: "sequence",
    text: { type: "FINAL CHAOS", kicker: "EVERYTHING AT ONCE", title: "MEMORISE.", highlight: "READ. WAIT. STRIKE.", sub: "Memorise the colours, follow the order rule, then wait for the GREEN GO before entering." },
    intro: { title: "FINAL CHAOS", body: "Memorise the sequence. Read the order rule (it may be backwards). Wait for the GREEN GO, ignore fakes and shouting, then enter it." },
    params: { length: 5, stepMs: 560, inputBaseMs: 3000, gate: true }
  }
];

export const LEVEL_COUNT = LEVELS.length;

export function getLevel(number) {
  return LEVELS[number - 1];
}

export function levelMeta(level) {
  return {
    number: level.number,
    name: level.text.type,
    tier: level.tier,
    tierLabel: TIERS[level.tier].label
  };
}

/** Generates a playable round for a level. Returns { challenge, spec, key, durationMs, minWindowMs }. */
export function buildRound(level, { rng, difficulty = 0 }) {
  const challenge = getChallenge(level.type);
  return { challenge, ...challenge.generate({ level, rng, difficulty }) };
}

// Levels used for Last One Standing overtime, after the 15 regular levels.
export const OVERTIME_LEVELS = [11, 12, 13, 14, 15];
