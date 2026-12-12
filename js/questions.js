// Round definitions. Add new challenge types here without changing the game engine.
export const ROUND_COUNT = 10;

export const rounds = [
  {type:"FORBIDDEN BUTTON", kicker:"YOUR FIRST TEST", title:"DO NOT", highlight:"PRESS RED.", sub:"The red button is forbidden. Follow the instruction.", mode:"forbidden", seconds:10},
  {type:"COLOR CONFUSION", kicker:"EYES ON THE SCREEN", title:"PRESS", highlight:"BLUE.", sub:"Choose the blue button. Don't let the labels fool you.", mode:"color", target:"blue", seconds:9},
  {type:"PATIENCE TEST", kicker:"HOLD YOUR NERVE", title:"WAIT FOR", highlight:"GREEN.", sub:"Do not click until the green signal appears.", mode:"wait", seconds:8},
  {type:"COLOR CONFUSION", kicker:"READ THE WHOLE THING", title:"DON'T PRESS", highlight:"YELLOW.", sub:"Choose any button except yellow.", mode:"avoid", target:"yellow", seconds:9},
  {type:"REFLEX CHECK", kicker:"TRUST YOUR TIMING", title:"PRESS", highlight:"GREEN NOW.", sub:"The green signal is live. React before time runs out.", mode:"quick", seconds:5},
  {type:"MIND TRICK", kicker:"SLOW DOWN", title:"PRESS THE", highlight:"WRONG COLOR.", sub:"The instruction is a trick. Press the color that is NOT shown in the word.", mode:"reverse", seconds:10},
  {type:"PATIENCE TEST", kicker:"DON'T GET FOOLED", title:"NOT YET.", highlight:"WAIT…", sub:"The screen will tell you when. Ignore the decoy.", mode:"decoy", seconds:9},
  {type:"COLOR CONFUSION", kicker:"ONE SIMPLE RULE", title:"PRESS", highlight:"ANYTHING BUT RED.", sub:"One color is off limits. Choose carefully.", mode:"avoid", target:"red", seconds:9},
  {type:"REFLEX CHECK", kicker:"FINAL STRETCH", title:"PRESS", highlight:"BLUE NOW.", sub:"Find blue. No second chances.", mode:"quickblue", seconds:5},
  {type:"FINAL TEST", kicker:"THE LAST CHANCE", title:"DO NOT", highlight:"PRESS ANYTHING.", sub:"The only winning move is to leave the buttons alone.", mode:"still", seconds:7}
];