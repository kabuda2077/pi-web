import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { DesktopFrame } from "@/extensions/frame/DesktopFrame";
import { I18nProvider } from "@/hooks/useI18n";

export default function Home() {
  return (
    <Suspense>
      <I18nProvider waitForLocale>
        <DesktopFrame>
          <AppShell />
        </DesktopFrame>
      </I18nProvider>
    </Suspense>
  );
}
