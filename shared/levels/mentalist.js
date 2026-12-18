// MENTALIST — 15 levels, 2 lives, 15 s per level (see shared/difficulties.js).
// Multi-step logic, cross-round memory, hidden rules, symbol mapping, attention switching,
// reversed logic, deceptive distractions and combined information.
// `plantVault: true` shows a vault code during that round; a later "vault" level asks for it.

export default [
  {
    type: "logic",
    text: { type: "TRIPLE RULE", kicker: "NO MARGIN", title: "EVERY CONDITION", highlight: "AT ONCE.", sub: "One tile. Several conditions." },
    intro: { title: "MENTALIST", body: "Fifteen seconds. Two lives. Every rule means exactly what it says." },
    params: { tier: "mentalist", count: 6 }
  },
  {
    type: "symbolmap",
    text: { type: "SYMBOL MATH", kicker: "DECODE", title: "MEMORISE", highlight: "THE KEY.", sub: "Symbols stand for numbers." },
    intro: { title: "NEW: SYMBOL MATH", body: "A key maps symbols to numbers, then vanishes. Work out the sum from memory." },
    params: { symbols: 3, terms: 3, showMs: 2600 }
  },
  {
    type: "stroop",
    plantVault: true,
    text: { type: "DECEPTIVE INK", kicker: "TRUST NOTHING", title: "THE INK,", highlight: "NOT THE BUTTON.", sub: "Even the buttons are painted wrong." },
    intro: { title: "REMEMBER THE VAULT", body: "A vault code appears this round. You will need it later." },
    params: { target: "ink", deranged: true }
  },
  {
    type: "sequence",
    text: { type: "BACKWARDS MEMORY", kicker: "REVERSE IT", title: "REPEAT IT", highlight: "BACKWARDS.", sub: "Last colour first." },
    params: { length: 5, stepMs: 600, direction: "backward" }
  },
  {
    type: "pattern",
    text: { type: "PATTERN PREDICTION", kicker: "TWO CYCLES", title: "SHAPE AND COLOUR", highlight: "CYCLE SEPARATELY.", sub: "Track both cycles." },
    params: { kind: "dual" }
  },
  {
    type: "conditional",
    text: { type: "NESTED CONDITIONS", kicker: "AND / OR", title: "FIRST RULE", highlight: "THAT MATCHES.", sub: "AND means both. OR means at least one." },
    params: { rules: 3, compound: true }
  },
  {
    type: "switch",
    text: { type: "ATTENTION SWITCH", kicker: "THREE RULES", title: "THE FRAME", highlight: "SETS THE RULE.", sub: "Red, blue and yellow frames ask different questions." },
    params: { items: 4, rules: 3 }
  },
  {
    type: "vault",
    text: { type: "VAULT RECALL", kicker: "CROSS-ROUND MEMORY", title: "THE CODE FROM", highlight: "EARLIER.", sub: "You saw it a few rounds ago." },
    params: {}
  },
  {
    type: "signal",
    text: { type: "LIGHTNING DECOY", kicker: "FASTEST FINGER", title: "ONLY GREEN.", highlight: "THEN STRIKE.", sub: "Ignore the yellow flicker. Fast reactions earn a bonus." },
    params: {
      signalRange: [1500, 6000], reactionScoring: true,
      initial: { color: "red", label: "WAIT FOR IT…" }, fakeOut: { color: "yellow", label: "STEADY…" }, signal: { color: "green", label: "NOW!" },
      messages: { early: "TOO EARLY. JUMPED THE GUN.", correct: "LIGHTNING.", timeout: "TOO SLOW. THE SIGNAL CAME AND WENT." }
    }
  },
  {
    type: "numseq",
    text: { type: "SEQUENCE BREAKER", kicker: "HIDDEN RULE", title: "CRACK", highlight: "THE SEQUENCE.", sub: "The rule is not simple addition." },
    params: { tier: "hard" }
  },
  {
    type: "combine",
    text: { type: "CLUE CHAIN+", kicker: "MEMORY + LOGIC", title: "CLUES", highlight: "VANISH.", sub: "Memorise every clue before the tiles appear." },
    params: { clues: 3, count: 7, hideClues: true, clueMs: 1300 }
  },
  {
    type: "recall",
    text: { type: "ORDER AFTER", kicker: "SEQUENCE MEMORY", title: "WHAT CAME", highlight: "NEXT?", sub: "Remember the order of the words." },
    params: { steps: 4, ask: "after", stepMs: 850 }
  },
  {
    type: "count",
    text: { type: "COUNT FLASH", kicker: "ONE GLANCE", title: "COUNT THE", highlight: "EXACT MATCHES.", sub: "Shape AND colour must both match." },
    params: { target: "shapeColor", items: [9, 12], showMs: 1700 }
  },
  {
    type: "logic",
    text: { type: "REVERSAL LOGIC", kicker: "WORDS FLIPPED", title: "BIGGEST MEANS", highlight: "SMALLEST.", sub: "Everything else is literal." },
    intro: { title: "REVERSED WORLD", body: "In this round BIGGEST means SMALLEST and SMALLEST means BIGGEST. Everything else keeps its meaning." },
    params: { tier: "reversal", count: 6 }
  },
  {
    type: "sequence",
    text: { type: "FINAL CHAOS", kicker: "EVERYTHING AT ONCE", title: "MEMORISE.", highlight: "READ. WAIT. STRIKE.", sub: "Memorise, follow the order rule, wait for the GREEN GO." },
    intro: { title: "FINAL CHAOS", body: "Memorise the sequence. Read the order rule (it may be backwards). Wait for the GREEN GO, ignore fakes and shouting, then enter it." },
    params: { length: 4, stepMs: 560, gate: true }
  }
];
