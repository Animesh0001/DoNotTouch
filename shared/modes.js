// Multiplayer game modes. The server reads the rule flags; the UI reads the copy.

export const MODES = {
  classic: {
    id: "classic",
    name: "CLASSIC BATTLE",
    short: "CLASSIC",
    tagline: "Same challenge for everyone. Highest score wins.",
    rules: ["Everyone gets the same 15 levels", "Correct = points + speed bonus", "Wrong = lose a life", "Highest score wins"],
    elimination: false,
    modifiers: false,
    overtime: false
  },
  survival: {
    id: "survival",
    name: "LAST ONE STANDING",
    short: "SURVIVAL",
    tagline: "Three lives each. Zero lives and you're out.",
    rules: ["Everyone starts with 3 lives", "Wrong = lose a life", "0 lives = eliminated, then spectate", "Last survivor wins"],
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
// Hard cap on Last One Standing rounds (15 levels plus overtime), so a match always ends.
export const MAX_SURVIVAL_ROUNDS = 30;
