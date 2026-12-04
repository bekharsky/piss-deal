import { PROMO_TAKES } from './promo-takes.js';

// Chase routes share the map, weather and alternate angles of the combat takes.
// Only the tracking camera cuts to a new position during the sprint.
const routes = [
  {
    district: 'harbor', action: 'Harbor market sprint', duration: 8.6,
    path: [[-7, 10.3], [-4.8, 6.65], [-1.65, 5.25], [-1.15, .62], [-.05, -2.65], [6.7, -2.5], [10.4, -5.7], [15, -4.65]],
    geese: [[-1.6, -.65, .05], [-4.1, 1.05, .3], [5.0, -2.2, 1.25]],
    directed: [[-5.8, 7.65, 10.2], [-3.8, 6.6, 9.4], [1.1, 1.4, -2.6], 58],
    cut: [2.78, [[-7.7, 4.65, 5.45], [-5.7, 5.2, 6.9], [1.15, 1.2, -1.45], 56]],
  },
  {
    district: 'kamppi', action: 'Amos Rex chase', duration: 9.1,
    path: [[-3.45, 31.25], [-1.75, 35.6], [3.6, 36.9], [6.5, 34.15], [8.65, 31.7], [14.5, 30.05], [19, 31.65]],
    geese: [[-1.95, .15, .03], [-2.7, 1.35, .45], [5.6, -.82, 1.60]],
    directed: [[-5.6, 9, -11.2], [-3.25, 7.45, -9.45], [1.5, 2.45, 4.6], 56],
    cut: [3.05, [[-4.4, 5.6, -8.45], [-2.5, 6.3, -9.3], [1.55, 1.4, 2.45], 57]],
  },
  {
    district: 'station', action: 'Race the tram', duration: 8.2, streetTime: 21.3,
    path: [[-2, 17.1], [3.3, 18.3], [6.7, 16.9], [12.2, 16.7], [15.4, 16.45], [18.8, 20.15], [18.2, 24]],
    geese: [[-2.0, .45, .05], [-3.8, -.7, .5], [5.2, -1.2, 1.10]],
    directed: [[-6.75, 7.25, 11], [-4.4, 6.55, 9.75], [1.65, 2.05, -3.4], 58],
    cut: [3.08, [[-5.9, 4.5, 6.95], [-3.8, 4.92, 8.48], [2.25, 1.6, -2.0], 56]],
  },
  {
    district: 'senate', action: 'Cathedral square chase', duration: 9.2,
    path: [[-9.2, 7.9], [-5.7, 3.1], [-4.95, -3.1], [-4.2, -9.6], [2.45, -10.65], [6.55, -8.4], [6.95, -4.25], [9.15, -.15]],
    geese: [[-1.65, .35, .05], [-3.4, -.4, .45], [5.3, 1.2, 1.55]],
    directed: [[-4.45, 7.5, 12.25], [-3.5, 6.1, 10.3], [1.25, 2.65, -3.75], 58],
    cut: [3.56, [[-5.6, 4.75, 7.85], [-2.5, 5.65, 8.9], [1.35, 1.95, -3.0], 56]],
  },
];

export const PROMO_ARENA_RUNS = routes.map(({ district, action, duration, path, geese, streetTime, directed, cut }) => {
  const { name, map, weather, views, seed } = PROMO_TAKES.find(take => take.id === district);
  return {
    id: `${district}-run`, name, map, weather, action, duration, seed,
    arena: { path, geese, streetTime },
    views: { ...views, directed },
    cut,
  };
});
