// Renders Fake Alert specs: tiles pop in and out of a grid on a schedule.
export default {
  ui: "alerts",
  render(spec, ctx) {
    const grid = document.createElement("div");
    grid.className = "alert-grid";
    grid.style.setProperty("--cols", spec.grid);
    const cells = Array.from({ length: spec.grid * spec.grid }, () => {
      const cell = document.createElement("div");
      cell.className = "alert-cell";
      grid.append(cell);
      return cell;
    });
    ctx.area.append(grid);
    for (const s of spec.signals) {
      let tile = null;
      // Tiles whose display window has already passed (e.g. after a reconnect) are skipped.
      ctx.at(s.at, () => {
        if (s.until !== null && ctx.elapsed() >= s.until) return;
        tile = ctx.button(s.color, s.label, () => ctx.submit({ signal: s.id }));
        tile.classList.add("alert-tile");
        tile.dataset.id = s.id;
        cells[s.cell].append(tile);
        ctx.sfx.signal();
      });
      if (s.until !== null) ctx.at(s.until, () => tile?.remove());
    }
  }
};
