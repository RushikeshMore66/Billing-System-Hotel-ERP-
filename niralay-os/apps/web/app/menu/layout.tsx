import { AppShell } from "../../shell/AppShell";
export default function MenuLayout({ children }: { children: React.ReactNode }) {
  return <AppShell pageTitle="Menu & Rates">{children}</AppShell>;
}
