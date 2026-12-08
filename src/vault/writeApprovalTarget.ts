import { FuzzySuggestModal, TFolder, type App } from "obsidian";
import { isPathInAllowedVaultFolders } from "../core/vaultScope.js";
import { t } from "../i18n/index.js";
export function chooseWriteApprovalTarget(app: App, allowedFolders: string[] | undefined, onSelect: (target: string) => void): void {
    class TargetPicker extends FuzzySuggestModal<string> {
        getItems() {
            const paths = app.vault.getAllLoadedFiles()
                .filter(file => file !== app.vault.getRoot() && isPathInAllowedVaultFolders(file.path, allowedFolders))
                .map(file => file instanceof TFolder ? `${file.path}/` : file.path)
                .sort();
            return ["", ...paths];
        }
        getItemText(target: string) { return target || "Any"; }
        onChooseItem(target: string) { onSelect(target); }
    }
    const modal = new TargetPicker(app);
    modal.setPlaceholder(t("input.chooseWriteTarget"));
    modal.open();
}
