import { PageHeader } from "@/components/ui/misc";
import { SettingsNav } from "./nav";

export default function SettingsLayout({ children }: LayoutProps<"/app/[ws]/settings">) {
  return (
    <>
      <PageHeader title="Settings" />
      <SettingsNav />
      {children}
    </>
  );
}
