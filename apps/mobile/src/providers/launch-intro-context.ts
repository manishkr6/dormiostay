import { createContext, useContext } from 'react';

const LaunchIntroActiveContext = createContext(false);

export const LaunchIntroActiveProvider = LaunchIntroActiveContext.Provider;

export function useLaunchIntroActive() {
  return useContext(LaunchIntroActiveContext);
}
