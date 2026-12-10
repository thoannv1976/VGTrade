import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';

export const metadata: Metadata = { title: 'Education Center' };

export default function EduPage() {
  return (
    <ComingSoon
      title="Education Center"
      phase="Phase 1–2, 7"
      description="Lecturers organise project-based learning: every team manages one company through a 15-week plan."
      items={[
        'Classes & student import (Excel/CSV)',
        'Teams & training companies',
        'Role assignment CEO…CTO',
        'Weekly assignments',
        'Rubrics & grading',
        'Business simulation & leaderboard',
      ]}
    />
  );
}
