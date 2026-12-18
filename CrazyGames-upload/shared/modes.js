// Multiplayer game modes. The server reads the rule flags; the UI reads the copy.

export const MODES = {
  classic: {
    id: "classic",
    name: "CLASSIC BATTLE",
    short: "CLASSIC",
    tagline: "Same challenge for everyone. Highest score wins.",
    rules: ["Everyone plays the same levels", "Correct = points + speed bonus", "Wrong = lose a life", "Highest score wins"],
    elimination: false,
    modifiers: false,
    overtime: false
  },
  survival: {
    id: "survival",
    name: "LAST ONE STANDING",
    short: "SURVIVAL",
    tagline: "Lose every life and you're out. Last survivor wins.",
    rules: ["Lives are set by the difficulty", "Wrong = lose a life", "0 lives = eliminated, then spectate", "Last survivor wins"],
    elimination: true,
    modifiers: false,
    overtime: true
  },
  chaos: {
    id: "chaos",
    name: "CHAOS BATTLE",
    short: "CHAOS",
    tagline: "Random personal modifiers every round. Good luck.",
    rules: ["Classic scoring", "Each player gets a random modifier", "Mirror, fake orders, short fuse, static", "Highest score wins"],
    elimination: false,
    modifiers: true,
    overtime: false
  }
};

export const MODE_IDS = Object.keys(MODES);
export const DEFAULT_MODE = "classic";
// Every mode can be played at every difficulty (shared/difficulties.js). The cap on Last One
// Standing rounds depends on the difficulty: see maxSurvivalRounds() in shared/levels.js.
