import { useEffect, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

type Permission = 'pending' | 'granted' | 'denied';

export function useCameraPermission(): Permission {
  const [permission, setPermission] = useState<Permission>(Platform.OS === 'android' ? 'pending' : 'granted');
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA, {
      title: 'Camera coach',
      message: 'PitchAnywhere uses the camera to count reps and check your form. Video is analysed on your phone and only saved, on your phone, if you say yes to that.',
      buttonPositive: 'Allow',
      buttonNegative: 'Not now',
    })
      .then((r) => setPermission(r === PermissionsAndroid.RESULTS.GRANTED ? 'granted' : 'denied'))
      .catch(() => setPermission('denied'));
  }, []);
  return permission;
}
