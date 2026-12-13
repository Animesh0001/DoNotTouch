// Renders "pick a button" specs (choice and reverse-psychology challenges).
export default {
  ui: "choice",
  render(spec, ctx) {
    for (const b of spec.buttons) {
      ctx.area.append(ctx.button(b.color, b.label, () => ctx.submit({ choice: b.id })));
    }
  }
};
