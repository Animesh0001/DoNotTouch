// EASY AS FUCK — 10 levels, 3 lives, 15 s per level (see shared/difficulties.js).
// Simple instructions, clear visual cues, basic memory and gentle traps.
// A level is data: a challenge type (shared/challenges) + params + copy.
// No two consecutive levels use the same mechanic.

export default [
  {
    type: "choice",
    text: { type: "FORBIDDEN BUTTON", kicker: "YOUR FIRST TEST", title: "DO NOT", highlight: "PRESS RED.", sub: "Two buttons. One is forbidden." },
    intro: { title: "HOW IT WORKS", body: "Read the instruction, then act before the timer runs out. A wrong move costs a life." },
    params: {
      buttons: [{ id: "red", color: "red", label: "RED" }, { id: "green", color: "green", label: "GREEN" }],
      shuffle: true, correct: ["green"], solution: "GREEN — RED WAS FORBIDDEN",
      messages: { correct: "GOOD INSTINCT. RED WAS THE TRAP.", wrong: "YOU PRESSED RED." }
    }
  },
  {
    type: "signal",
    text: { type: "PATIENCE TEST", kicker: "HOLD YOUR NERVE", title: "WAIT FOR", highlight: "GREEN.", sub: "Press only once the button turns green." },
    intro: { title: "NEW: PATIENCE", body: "Some rounds have a signal. Pressing before it appears is a mistake." },
    params: {
      signalRange: [1800, 4200],
      initial: { color: "red", label: "WAIT…" }, signal: { color: "green", label: "GO!" },
      messages: { early: "TOO EARLY. PATIENCE IS A SKILL.", correct: "PERFECT TIMING." }
    }
  },
  {
    type: "oddone",
    text: { type: "ODD ONE OUT", kicker: "LOOK CLOSELY", title: "FIND THE", highlight: "DIFFERENT SHAPE.", sub: "One shape isn't like the others." },
    intro: { title: "NEW: ODD ONE OUT", body: "All tiles match except one. Tap the one that's different." },
    params: { set: "shapes", count: 6 }
  },
  {
    type: "choice",
    text: { type: "COLOUR CHECK", kicker: "EYES ON THE SCREEN", title: "PRESS", highlight: "BLUE.", sub: "Find the blue button. The order changes every time." },
    params: { shuffle: true, correct: ["blue"], solution: "BLUE", messages: { correct: "CLEAN HIT.", wrong: "WRONG COLOUR." } }
  },
  {
    type: "logic",
    text: { type: "NUMBER RULE", kicker: "THINK FIRST", title: "FOLLOW", highlight: "THE RULE.", sub: "Exactly one tile matches." },
    intro: { title: "NEW: NUMBER RULES", body: "Tiles carry numbers. Read the rule and tap the only tile that fits it." },
    params: { tier: "easy", count: 4 }
  },
  {
    type: "choice",
    text: { type: "TRIPLE AVOID", kicker: "READ IT ALL", title: "DON'T PRESS", highlight: "", sub: "Three colours are banned. Only one is safe." },
    params: { avoidAllBut: true, shuffle: true, messages: { correct: "YOU FOUND THE SAFE ONE.", wrong: "THAT COLOUR WAS BANNED." } }
  },
  {
    type: "oddone",
    text: { type: "LOOK-ALIKES", kicker: "SHARP EYES", title: "SPOT THE", highlight: "IMPOSTOR.", sub: "One character only looks the same." },
    params: { set: "lookalike", count: 6 }
  },
  {
    type: "pattern",
    text: { type: "WHAT COMES NEXT", kicker: "SPOT THE CYCLE", title: "CONTINUE", highlight: "THE PATTERN.", sub: "The colours repeat. Pick the next one." },
    intro: { title: "NEW: PATTERNS", body: "A row of shapes follows a repeating cycle. Tap what comes next." },
    params: { kind: "colors2" }
  },
  {
    type: "choice",
    text: { type: "RESTRAINT TEST", kicker: "HANDS OFF", title: "DO NOT", highlight: "PRESS ANYTHING.", sub: "The only winning move is to leave the buttons alone." },
    intro: { title: "NEW: RESTRAINT", body: "Sometimes the only winning move is to do nothing. Let the timer run out." },
    params: {
      buttons: [{ id: "dont", color: "red", label: "DON'T" }, { id: "press", color: "green", label: "PRESS" }],
      correct: [], timeoutCorrect: true, solution: "DON'T PRESS ANYTHING",
      messages: { correct: "", wrong: "YOU COULDN'T RESIST.", timeout: "NERVES OF STEEL. HANDS OFF." }
    }
  },
  {
    type: "sequence",
    text: { type: "MEMORY FLASH", kicker: "WATCH CLOSELY", title: "MEMORISE", highlight: "THE COLOURS.", sub: "Watch the pads flash, then repeat them in order." },
    intro: { title: "NEW: MEMORY", body: "Colours flash one by one, then hide. Tap them back in the same order." },
    params: { length: 3, stepMs: 800 }
  }
];
