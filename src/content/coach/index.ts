import { foundationExtension } from "./foundation-extension";
import { readingExtension } from "./reading-extension";
import { listeningExtension } from "./listening-extension";
import { outputExtension } from "./output-extension";
import { foundationLessons } from "./foundation";
import { readingLessons } from "./reading";
import { outputLessons } from "./output";
import { listeningLessons } from "./listening";

// 只在服务端加载题库。已发布的题目按原顺序保留，替换整课时使用新 id。
export const coachLessons = [...foundationLessons, ...readingLessons, ...listeningLessons, ...outputLessons,
  ...foundationExtension, ...readingExtension, ...listeningExtension, ...outputExtension];
export const coachCatalog = new Map(coachLessons.map((lesson) => [lesson.id, lesson]));
