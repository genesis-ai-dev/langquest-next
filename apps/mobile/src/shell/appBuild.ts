// This store build, so a page kept before a restart knows a store update came
// between (reopenModel.ts). A browser has none (appBuild.web.ts).
import * as Application from 'expo-application';

/** This store build, as "version (build)": another one when the page is read back means a store update came between. */
export function appBuild(): string | null {
  const version = Application.nativeApplicationVersion;
  return version ? `${version} (${Application.nativeBuildVersion ?? ''})` : null;
}
