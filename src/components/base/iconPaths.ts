import { iconPathsPart1 } from './iconPaths_part1';
import { iconPathsPart2 } from './iconPaths_part2';
import { iconPathsPart3 } from './iconPaths_part3';
import { iconPathsPart4 } from './iconPaths_part4';

export const iconPaths: Record<string, string> = {
  mdiLockOutline: 'M6 9V7a6 6 0 1 1 12 0v2h2v13H4V9zM8 9h8V7a4 4 0 1 0-8 0zM6 11v9h12v-9zM11 14h2v4h-2z',
  mdiLockOpenOutline: 'M6 9V7a6 6 0 0 1 12 0h-2a4 4 0 1 0-8 0v2h12v13H4V9zM6 11v9h12v-9zM11 14h2v4h-2z',
  ...iconPathsPart1, ...iconPathsPart2, ...iconPathsPart3, ...iconPathsPart4,
  mdiWeatherSunny: 'M11 1h2v4h-2zM11 19h2v4h-2zM1 11h4v2H1zM19 11h4v2h-4zM4 3l3 3-1 1-3-3zM17 18l1-1 3 3-1 1z' +
    'M3 20l3-3 1 1-3 3zM17 6l3-3 1 1-3 3zM6 12a6 6 0 1 1 12 0a6 6 0 1 1-12 0M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
  mdiWeatherNight: 'M12 2a10 10 0 1 0 10 11A9 9 0 0 1 12 2M9 5a11 11 0 0 0 10 11A8 8 0 1 1 9 5',
  mdiBellOutline: 'M11 2h2v2q6 1 6 8v3l2 2v2H3v-2l2-2v-3q0-7 6-8zM12 6q-5 0-5 6v4l-1 1h12l-1-1v-4q0-6-5-6M9 20h6q-3 5-6 0',
  mdiSchoolOutline: 'M1 8l11-6 11 6v9h-2v-8l-9 5zM5 8l7 4 7-4-7-4zM5 12l2 1v4l5 2 5-2v-4l2-1v6l-7 3-7-3z',
  mdiFileCodeOutline: 'M4 2h11l5 5v15H4zM6 4v16h12V9h-5V4zM11 11l-3 3 3 3v-2l-1-1 1-1zM13 11v2l1 1-1 1v2l3-3z',
};
