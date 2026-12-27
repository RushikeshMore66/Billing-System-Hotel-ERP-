import { AppShell } from "../../shell/AppShell";

export default function HelpLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AppShell pageTitle="Help & Support">{children}</AppShell>;
}
