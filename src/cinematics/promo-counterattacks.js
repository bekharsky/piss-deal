import { PROMO_TAKES } from './promo-takes.js';

const counterattacks = [
  {
    district: 'harbor', action: 'Turn and fight', duration: 7.3,
    arena: {
      start: [-7, 7], finish: [2, 4], exit: [1.1, -.5], fightAt: .79,
      geese: [[-2.8, -.4, .02], [-4.3, .8, .42], [4.5, -1.25, 1.3]],
      footwork: [[0, .93, 0], [.45, .70, .12], [.91, 0, .12], [1.85, 0, .02],
        [2.95, -.17, -.28], [4.24, .12, .40], [5.45, .18, 0], [6.8, .85, 0]],
    },
    directed: [[-5.3, 7.65, 12.2], [-3.9, 6.72, 10.1], [-.3, 1.6, -2.0], 58],
    cut: [1.03, [[-2.65, 4.9, 10.3], [-.55, 5.2, 10.25], [-.25, 1.2, -.55], 59]],
  },
  {
    district: 'station', action: 'Hold the crossing', duration: 7.2,
    arena: {
      start: [12.2, 16.7], finish: [20.5, 16.2], exit: [18.8, 20.15], streetTime: 23.55, fightAt: .23,
      geese: [[3.3, 0, .03], [4.5, -1.43, .44], [5.9, .6, .9], [6.9, -1.42, 1.8]],
      footwork: [[0, .75, .12], [.52, .25, .08], [1.22, .02, -.04], [2.55, .08, .12],
        [3.48, .22, -.35], [4.48, .54, .16], [5.8, .79, -.1]],
    },
    directed: [[-5.8, 6.7, 10.7], [-4.35, 5.95, 10.35], [2.05, 2.16, -3.1], 60],
    cut: [1.61, [[-.55, 5.12, 9.65], [.92, 4.95, 9.39], [2.55, 1.35, -1.3], 55]],
  },
  {
    district: 'senate', action: 'Break the flock', duration: 7.1,
    arena: {
      start: [6.4, 5.25], finish: [1.3, -3.3], fightAt: .24,
      geese: [[3.65, 0, .04], [4.5, -1.52, .27], [4.92, 1.45, .54], [6.6, -1.72, 1.75]],
      footwork: [[0, .64, -.12], [.55, .06, -.24], [1.43, .04, .27], [2.38, .11, -.45],
        [3.28, .37, -.22], [4.6, .57, .15], [6.45, .82, -.1]],
    },
    directed: [[3.0, 7.4, 11.6], [1.75, 6.65, 10.4], [-2.15, 2.1, -3.1], 61],
    cut: [1.76, [[2.15, 4.1, 8.95], [.35, 4.45, 9.1], [-1.5, 1.5, -2.3], 57]],
  },
];

export const PROMO_COUNTERATTACKS = counterattacks.map(({ district, action, duration, arena, directed, cut }) => {
  const { name, map, weather, views, seed } = PROMO_TAKES.find(take => take.id === district);
  return {
    id: `${district}-counter`, name, map, weather, action, duration, seed,
    arena,
    views: { ...views, directed },
    cut,
  };
});
