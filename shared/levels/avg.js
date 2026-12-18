// TOUGH LUCK — 12 levels, 3 lives, 12 s per level (see shared/difficulties.js).
// Two-step reasoning, colour/word conflict, reverse instructions, short-term memory,
// misleading cues and basic patterns.

export default [
  {
    type: "logic",
    text: { type: "DOUBLE RULE", kicker: "TWO CONDITIONS", title: "BOTH RULES", highlight: "MUST MATCH.", sub: "Exactly one tile satisfies both." },
    intro: { title: "DOUBLE RULES", body: "Each tile has a shape, a colour and a number. Find the one tile that meets every condition." },
    params: { tier: "avg", count: 5 }
  },
  {
    type: "choice",
    text: { type: "MIND TRICK", kicker: "SLOW DOWN", title: "PRESS THE", highlight: "LYING BUTTON.", sub: "One button's word doesn't match its colour. Press that one." },
    intro: { title: "NEW: MIND TRICKS", body: "Words can lie. Look at what a button IS, not what it SAYS." },
    params: { mismatch: "random", shuffle: true, messages: { correct: "YOU SAW THROUGH THE TRICK.", wrong: "THE WORDS GOT YOU." } }
  },
  {
    type: "stroop",
    text: { type: "INK NOT WORD", kicker: "BRAIN FIGHT", title: "THE INK,", highlight: "NOT THE WORD.", sub: "Tap the colour the word is painted in." },
    intro: { title: "NEW: INK VS WORD", body: "A colour word is painted in a different colour. Answer the INK." },
    params: { target: "ink" }
  },
  {
    type: "switch",
    text: { type: "RULE SWITCH", kicker: "WATCH THE FRAME", title: "THE FRAME", highlight: "SETS THE RULE.", sub: "Answer YES or NO for each item." },
    intro: { title: "NEW: RULE SWITCH", body: "Items appear one at a time. The frame colour tells you which question to answer. One wrong answer fails the round." },
    params: { items: 3, rules: 2 }
  },
  {
    type: "sequence",
    text: { type: "MEMORY TRAP", kicker: "WATCH CLOSELY", title: "MEMORISE", highlight: "THE SEQUENCE.", sub: "Watch the pads flash, then repeat the colours in order." },
    params: { length: 4, stepMs: 650 }
  },
  {
    type: "opposite",
    text: { type: "REVERSE PSYCHOLOGY", kicker: "DO THE OPPOSITE", title: "", highlight: "", sub: "Whatever the instruction says, press the OTHER button." },
    intro: { title: "NEW: REVERSE PSYCHOLOGY", body: "Work out what the instruction literally tells you to press, then press the OTHER one." },
    params: {}
  },
  {
    type: "numseq",
    text: { type: "NUMBER SEQUENCE", kicker: "FIND THE RULE", title: "WHAT", highlight: "COMES NEXT?", sub: "The numbers follow one rule." },
    intro: { title: "NEW: SEQUENCES", body: "Find the rule behind the numbers and pick the next one." },
    params: { tier: "avg" }
  },
  {
    type: "conditional",
    text: { type: "IF / ELSE", kicker: "IN ORDER", title: "FIRST RULE", highlight: "THAT MATCHES.", sub: "Check the rules top to bottom." },
    intro: { title: "NEW: IF / ELSE", body: "Check the rules from the top. The first one that matches the tile decides the answer." },
    params: { rules: 2 }
  },
  {
    type: "recall",
    text: { type: "RECALL THE ORDER", kicker: "READ FAST", title: "REMEMBER", highlight: "THE WORDS.", sub: "Words flash in misleading ink." },
    params: { steps: 4, ask: "index", stepMs: 950 }
  },
  {
    type: "alerts",
    text: { type: "FAKE ALERT", kicker: "TRUST NOTHING", title: "ONLY THE", highlight: "REAL ALERT.", sub: "Press only the RED tile that says ALERT." },
    intro: { title: "NEW: FAKE ALERT", body: "Warnings pop up across the grid. Only a RED tile reading ALERT is genuine." },
    params: {}
  },
  {
    type: "count",
    text: { type: "COUNT & HIDE", kicker: "QUICK GLANCE", title: "COUNT,", highlight: "THEN REMEMBER.", sub: "The picture disappears." },
    params: { target: "shape", items: [8, 10], showMs: 2400 }
  },
  {
    type: "combine",
    text: { type: "CLUE CHAIN", kicker: "PUT IT TOGETHER", title: "EVERY CLUE", highlight: "MATTERS.", sub: "Only one tile fits all clues." },
    intro: { title: "NEW: CLUE CHAINS", body: "Clues arrive one by one. Combine them to find the single tile that fits all of them." },
    params: { clues: 2, count: 6 }
  }
];
