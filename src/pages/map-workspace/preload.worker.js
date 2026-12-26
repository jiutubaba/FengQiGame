import { inspectPreloadWorkspace } from "../../../shared/preload-workspace.js";

self.onmessage = ({ data: { revision, workspace } }) => {
  const inspection = inspectPreloadWorkspace(workspace);
  self.postMessage({ revision, inspection });
};
