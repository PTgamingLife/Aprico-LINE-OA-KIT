// Course days in the Aprico OA: the word that starts the class, and the days it works on.
export const COURSE_WORD = '課程開始';
/** Asia/Taipei days on which the word works and the free five messages are paused. */
export const COURSE_DAYS = ['2026-11-29'];
export const courseDay = (now: number) => COURSE_DAYS.includes(new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10));
