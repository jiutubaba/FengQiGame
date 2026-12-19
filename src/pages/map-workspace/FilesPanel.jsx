import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  CloudUpload,
  File,
  FileImage,
  FileJson,
  Folder,
  FolderPlus,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import { api, download } from "../../api/client";
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  Modal,
  useConfirm,
  useToast,
} from "../../components/ui";
import { formatBytes, formatDate } from "../../utils/format";

export default function FilesPanel({ mapId }) {
  const [items, setItems] = useState([]),
    [folder, setFolder] = useState(""),
    [folderOpen, setFolderOpen] = useState(false),
    [folderName, setFolderName] = useState(""),
    [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [loadedFolder, setLoadedFolder] = useState(null);
  const [uploadError, setUploadError] = useState("");
  const uploadInFlight = useRef(false);
  const folderRequestId = useRef(0);
  const inputRef = useRef(null),
    confirmAction = useConfirm(),
    toast = useToast();
  const load = useCallback(async () => {
    const requestId = ++folderRequestId.current;
    setLoading(true);
    setLoadError("");
    try {
      const nextItems = await api(
        `/api/maps/${mapId}/files?folder=${encodeURIComponent(folder)}`,
      );
      if (requestId !== folderRequestId.current) return;
      setItems(nextItems);
      setLoadedFolder(folder);
    } catch (error) {
      if (requestId === folderRequestId.current) setLoadError(error.message);
    } finally {
      if (requestId === folderRequestId.current) setLoading(false);
    }
  }, [mapId, folder]);
  useEffect(() => {
    load();
    return () => {
      folderRequestId.current += 1;
    };
  }, [load]);
  const uploadFiles = async (files) => {
    if (!files?.length || uploadInFlight.current) return;
    uploadInFlight.current = true;
    setUploading(true);
    setUploadError("");
    try {
      const form = new FormData();
      [...files].forEach((file) => form.append("files", file));
      await api(
        `/api/maps/${mapId}/files/upload?folder=${encodeURIComponent(folder)}`,
        { method: "POST", body: form },
      );
      toast("文件上传完成");
      load();
    } catch (error) {
      setUploadError(error.message);
    } finally {
      uploadInFlight.current = false;
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };
  const createFolder = async () => {
    try {
      await api(`/api/maps/${mapId}/files/folder`, {
        method: "POST",
        body: { name: folderName, parent: folder },
      });
      setFolderOpen(false);
      setFolderName("");
      toast("文件夹已创建");
      load();
    } catch (error) {
      toast(error.message, "danger");
    }
  };
  const remove = async (item) => {
    if (
      !(await confirmAction({
        title: item.kind === "folder" ? "删除文件夹" : "删除文件",
        description: `确认删除“${item.name}”${item.kind === "folder" ? "及其全部内容" : ""}？`,
        detail:
          item.kind === "folder"
            ? "文件夹内的全部文件和子目录都会一并删除，无法撤销。"
            : "文件删除后无法从后台恢复。",
        confirmLabel: "确认删除",
      }))
    )
      return;
    try {
      await api(`/api/maps/${mapId}/files/${item.id}`, { method: "DELETE" });
      toast("已删除");
      load();
    } catch (error) {
      toast(error.message, "danger");
    }
  };
  const openItem = (item) =>
    item.kind === "folder"
      ? setFolder(item.relativePath)
      : download(
          `/api/maps/${mapId}/files/${item.id}/download`,
          item.name,
        ).catch((error) => toast(error.message, "danger"));
  const parent = folder.includes("/")
    ? folder.slice(0, folder.lastIndexOf("/"))
    : "";
  const hasCurrentFolderData = loadedFolder === folder;
  if (loading && !hasCurrentFolderData) {
    return <div className="loading-state">正在读取文件目录…</div>;
  }
  if (loadError && !hasCurrentFolderData) {
    return (
      <ErrorState
        title="文件目录读取失败"
        description={loadError}
        onRetry={load}
      />
    );
  }
  return (
    <>
      {loadError && (
        <InlineAlert
          tone="danger"
          title="文件目录刷新失败"
          description={`${loadError}；当前仍显示上一次成功读取的数据。`}
          action={<Button onClick={load}>重新尝试</Button>}
        />
      )}
      <div
        className="file-drop-banner"
        aria-busy={uploading}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          uploadFiles(event.dataTransfer.files);
        }}
      >
        <CloudUpload size={22} />
        <div>
          <strong>
            {uploading ? "正在上传，请稍候…" : "拖入文件即可上传"}
          </strong>
          <small>单文件上限由服务器 UPLOAD_MAX_MB 配置，禁止可执行脚本。</small>
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          disabled={uploading}
          onChange={(event) => uploadFiles(event.target.files)}
        />
        <Button
          variant="primary"
          icon={Upload}
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
        >
          {uploading ? "正在上传…" : "上传文件"}
        </Button>
      </div>
      {uploadError && (
        <InlineAlert
          tone="danger"
          title="文件上传失败"
          description={uploadError}
          action={
            <Button onClick={() => inputRef.current?.click()}>
              重新选择文件
            </Button>
          }
        />
      )}
      <div className="file-toolbar">
        <div className="folder-crumb">
          <Folder size={15} />
          <strong>根目录</strong>
          {folder && (
            <>
              <ArrowUpRight size={14} />
              <span>{folder}</span>
            </>
          )}
        </div>
        <div className="section-actions">
          <Button icon={FolderPlus} onClick={() => setFolderOpen(true)}>
            新建文件夹
          </Button>
          <Button
            icon={ArrowLeft}
            onClick={() => setFolder(parent)}
            disabled={!folder || uploading}
          >
            返回上级
          </Button>
          <Button icon={RefreshCw} onClick={load} disabled={loading}>
            {loading ? "刷新中…" : "刷新列表"}
          </Button>
        </div>
      </div>
      {items.length ? (
        <div className="file-grid">
          {items.map((item) => {
            const Icon =
              item.kind === "folder"
                ? Folder
                : item.mimeType?.includes("image")
                  ? FileImage
                  : item.mimeType?.includes("json")
                    ? FileJson
                    : File;
            return (
              <article key={item.id} className="file-item">
                <button
                  className="file-open"
                  disabled={uploading && item.kind === "folder"}
                  onClick={() => openItem(item)}
                >
                  <div className={`file-icon file-${item.kind}`}>
                    <Icon size={26} />
                  </div>
                  <div className="file-copy">
                    <strong>{item.name}</strong>
                    <span>
                      {item.kind === "folder"
                        ? "文件夹"
                        : formatBytes(item.sizeBytes)}{" "}
                      · {formatDate(item.updatedAt)}
                    </span>
                  </div>
                </button>
                <button
                  aria-label={`删除${item.kind === "folder" ? "文件夹" : "文件"} ${item.name}`}
                  onClick={() => remove(item)}
                >
                  <Trash2 size={16} />
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={Folder}
          title="当前目录为空"
          description="上传文件或创建文件夹后会显示在这里。"
        />
      )}
      <Modal
        open={folderOpen}
        onClose={() => setFolderOpen(false)}
        title="新建文件夹"
        eyebrow="NEW FOLDER"
        footer={
          <>
            <Button onClick={() => setFolderOpen(false)}>取消</Button>
            <Button
              variant="primary"
              onClick={createFolder}
              disabled={!folderName.trim()}
            >
              创建
            </Button>
          </>
        }
      >
        <Field label="文件夹名称" hint="名称不能包含路径分隔符">
          <input
            className="input"
            value={folderName}
            onChange={(event) => setFolderName(event.target.value)}
          />
        </Field>
      </Modal>
    </>
  );
}
