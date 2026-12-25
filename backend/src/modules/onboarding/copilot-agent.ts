import { MoodType } from '../../entities/employee-mood.entity';
import { OnboardingTask } from '../../entities/onboarding-task.entity';

export type CopilotToolActionType = 'COMPLETE_TASK' | 'CHECKIN_MOOD';

export interface CopilotToolActionResult {
  type: CopilotToolActionType;
  status: 'EXECUTED' | 'ALREADY_DONE';
  summary: string;
  taskIds?: number[];
  taskTitles?: string[];
  progressPercent?: number;
  completedTasks?: number;
  totalTasks?: number;
  mood?: MoodType;
  isBurnoutRisk?: boolean;
}

export interface DetectedTaskCompletionIntent {
  type: 'COMPLETE_TASK';
  matchedTasks: OnboardingTask[];
}

export interface DetectedMoodCheckInIntent {
  type: 'CHECKIN_MOOD';
  mood: MoodType;
  feedbackText: string;
}

export type DetectedCopilotIntent =
  | DetectedTaskCompletionIntent
  | DetectedMoodCheckInIntent
  | null;

const VIETNAMESE_STOPWORDS = new Set([
  'va',
  'cua',
  'cho',
  'voi',
  'tai',
  'cac',
  'nhung',
  'nay',
  'da',
  'duoc',
  'la',
  'trong',
  've',
  'em',
  'minh',
  'toi',
  'anh',
  'chi',
  'giup',
  'nhe',
  'nha',
  'roi',
  'vua',
  'moi',
  'xong',
  'hoan',
  'thanh',
  'nhiem',
  'vu',
  'task',
  'muc',
  'tich',
  'danh',
  'dau',
  'checklist',
  'onboarding',
]);

export function normalizeVietnamese(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeSignificant(text: string): string[] {
  return normalizeVietnamese(text)
    .split(' ')
    .filter((token) => token.length >= 2 && !VIETNAMESE_STOPWORDS.has(token));
}

const QUESTION_ONLY_SIGNALS =
  /\b(la gi|bao nhieu|nhu the nao|o dau|khi nao|ngay nao|may ngay|quy dinh|chinh sach)\b|\?$/;

const TASK_ACTION_SIGNALS =
  /\b(tich|danh dau|hoan thanh|lam xong|da xong|vua xong|da ky|da nop|da nhan|cai xong|da cai|da gap|da hop|mark done|complete task)\b/;

const MOOD_ACTION_SIGNALS =
  /\b(check in|checkin|ghi nhan mood|ghi nhan cam xuc|cap nhat mood|cap nhat cam xuc|cham cong cam xuc|bao cao tam trang|mood hom nay|cam xuc hom nay)\b/;

const GREAT_MOOD_KEYWORDS =
  /\b(tuyet voi|rat vui|vui ve|phan khoi|hao hung|nang luong|tot lam|great|happy|awesome)\b/;
const STRESSED_MOOD_KEYWORDS =
  /\b(cang thang|stress|stressed|ap luc|met moi|qua tai|burnout|kiet suc|deadline|nan|kho khan)\b/;
const NORMAL_MOOD_KEYWORDS = /\b(binh thuong|on dinh|tam on|normal|ok|okay)\b/;

/**
 * Matches an employee's natural-language message against their pending onboarding tasks
 * or daily mood check-in intent without triggering false positives on normal policy questions.
 */
export function detectCopilotToolIntent(
  rawMessage: string,
  pendingTasks: OnboardingTask[],
): DetectedCopilotIntent {
  const normalized = normalizeVietnamese(rawMessage);
  if (!normalized) return null;

  // 1. Check explicit daily mood check-in intent first
  if (MOOD_ACTION_SIGNALS.test(normalized)) {
    let mood: MoodType = MoodType.NORMAL;
    if (STRESSED_MOOD_KEYWORDS.test(normalized)) {
      mood = MoodType.STRESSED;
    } else if (GREAT_MOOD_KEYWORDS.test(normalized)) {
      mood = MoodType.GREAT;
    } else if (NORMAL_MOOD_KEYWORDS.test(normalized)) {
      mood = MoodType.NORMAL;
    }

    return {
      type: 'CHECKIN_MOOD',
      mood,
      feedbackText: rawMessage.trim().slice(0, 500),
    };
  }

  // 2. Avoid falsely executing task completion on pure policy questions
  if (QUESTION_ONLY_SIGNALS.test(normalized) && !/\b(tich|danh dau|mark done)\b/.test(normalized)) {
    return null;
  }

  // 3. Check onboarding task completion intent
  if (TASK_ACTION_SIGNALS.test(normalized) && pendingTasks.length > 0) {
    const queryTokens = new Set(tokenizeSignificant(rawMessage));
    if (queryTokens.size === 0) return null;

    const scored = pendingTasks
      .map((task) => {
        const titleTokens = tokenizeSignificant(task.title);
        const descTokens = tokenizeSignificant(task.description || '');

        let titleMatches = 0;
        for (const tok of titleTokens) {
          if (queryTokens.has(tok)) titleMatches += 1;
        }
        let descMatches = 0;
        for (const tok of descTokens) {
          if (queryTokens.has(tok)) descMatches += 1;
        }

        // Exact phrase boost or multi-token overlap
        const score = titleMatches * 3 + descMatches;
        return { task, score, titleMatches };
      })
      .filter((item) => item.titleMatches >= 1 && item.score >= 3)
      .sort((a, b) => b.score - a.score);

    if (scored.length > 0) {
      // Allow completing up to 3 strongly matched tasks mentioned in one message
      const bestScore = scored[0].score;
      const matchedTasks = scored
        .filter((item) => item.score >= Math.max(3, bestScore * 0.5))
        .slice(0, 3)
        .map((item) => item.task);

      return {
        type: 'COMPLETE_TASK',
        matchedTasks,
      };
    }
  }

  return null;
}
