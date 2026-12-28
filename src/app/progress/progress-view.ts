import type { SkillProfile } from "@/domain/models";
import type { Repositories } from "@/repositories/ports";

/** Server-only inputs shared by the progress views. */
export interface ProgressView {
  repos: Repositories;
  profileId: string;
  skillProfile: SkillProfile | null;
  today: string;
  recentFrom: string;
}
