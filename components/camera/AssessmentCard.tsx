import { router } from 'expo-router';
import { Text, View } from 'react-native';

import { Ionicons } from '@/components/Icon';
import { Button, Card } from '@/components/ui';
import { COLORS } from '@/constants/options';
import { ASSESSMENT_CHECKS, assessmentReports, overallChange, overallRating } from '@/lib/assessment';
import type { FormCheckLog } from '@/lib/types';

/** Entry point to the full assessment, with the latest result. */
export function AssessmentCard({ formChecks }: { formChecks?: FormCheckLog[] }) {
  const reports = assessmentReports(formChecks);
  const last = reports[reports.length - 1];
  const before = reports[reports.length - 2];
  const change = last ? overallChange(last, before) : null;
  return (
    <Card className="gap-3 border-pitch/50">
      <View className="flex-row items-center gap-3">
        <Ionicons name="body" size={28} color={COLORS.pitch} />
        <View className="flex-1">
          <Text className="text-base font-bold text-white">Full form and skills assessment</Text>
          <Text className="text-xs leading-4 text-ink-soft">
            {last
              ? `Last: ${last.overall}%, ${overallRating(last)} (${last.date})${change !== null ? ` · ${change >= 0 ? '+' : '−'}${Math.abs(change)} since the one before` : ''}`
              : `${ASSESSMENT_CHECKS.length} camera checks plus ball skills in about 6 minutes. See your strengths and what to fix.`}
          </Text>
        </View>
      </View>
      <Button label={last ? 'See results or go again' : 'Start the assessment'} icon="videocam" onPress={() => router.push('/camera/assessment')} />
    </Card>
  );
}
