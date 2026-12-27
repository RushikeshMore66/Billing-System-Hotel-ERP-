import { AppShell } from "../../shell/AppShell";

export default function NightReportLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AppShell pageTitle="Night Brief">{children}</AppShell>;
}
