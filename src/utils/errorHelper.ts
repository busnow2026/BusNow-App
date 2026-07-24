import { Alert } from 'react-native';

/**
 * Translates low-level technical network exceptions (like fetch failed, timeout, offline)
 * into friendly, clear, user-facing notifications.
 */
export const handleNetworkError = (error: any, fallbackTitle = 'Ошибка подключения', fallbackMessage = 'Не удалось загрузить данные. Пожалуйста, попробуйте позже.') => {
  console.warn('Captured network error:', error);
  
  const errorMessage = error?.message || String(error);
  let friendlyMessage = fallbackMessage;

  // Detect network offline or request timeouts
  if (
    errorMessage.includes('fetch failed') || 
    errorMessage.includes('Network request failed') || 
    errorMessage.includes('timed out') ||
    errorMessage.includes('timeout') ||
    errorMessage.includes('NetworkError')
  ) {
    friendlyMessage = 'Потеряно соединение с сервером. Пожалуйста, проверьте подключение к интернету.';
  } else if (errorMessage.includes('database') || errorMessage.includes('relation') || errorMessage.includes('schema')) {
    friendlyMessage = 'Проводятся технические работы. Пожалуйста, повторите попытку через минуту.';
  }

  Alert.alert(fallbackTitle, friendlyMessage, [{ text: 'ОК' }]);
};
