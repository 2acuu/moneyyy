const Clock = {
  advance(min){ player.clock.elapsed = Math.min(CONFIG.CLOCK.DAY_LENGTH_MIN, player.clock.elapsed + min); },
  finishDay(){ player.clock.elapsed = CONFIG.CLOCK.DAY_LENGTH_MIN; }
};