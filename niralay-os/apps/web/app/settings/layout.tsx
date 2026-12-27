import { AppShell } from "../../shell/AppShell";

export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AppShell pageTitle="Settings">{children}</AppShell>;
}
