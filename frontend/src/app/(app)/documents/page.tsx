import { FolderOpen } from "lucide-react";
import { DocumentLibrary } from "@/components/documents/library";
import { LibraryArt } from "@/components/illustrations/scenes";
import { Page } from "@/components/shared/page";

export const metadata = { title: "Documents" };
export default function Page_() {
  return (
    <Page icon={FolderOpen} hue="sky" eyebrow="Document Library" art={<LibraryArt className="w-full" />} title="Your documents, organised."
      description="Upload PDFs, scans and images, then analyse them with every tool. Switch between grid and list view any time.">
      <DocumentLibrary full />
    </Page>
  );
}
