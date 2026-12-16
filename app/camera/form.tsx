import { Stack } from 'expo-router';

import { FormStudio } from '@/components/form/FormStudio';

/** 3D form coach. The Android app shows the website's copy of this page (see FormStudio.tsx). */
export default function FormPage() {
  return (
    <>
      <Stack.Screen options={{ title: '3D form coach' }} />
      <FormStudio />
    </>
  );
}
