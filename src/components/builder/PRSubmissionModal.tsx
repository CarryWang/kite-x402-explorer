import React from 'react';
import { ClipboardCopyButton } from './ClipboardCopyButton.js';
import type { ServiceManifest } from '../../types/service.js';
import { registryNewFileLink } from '../../lib/github-new-file.js';
import {
  X,
  GitPullRequest,
  ExternalLink,
  Terminal,
  FileText,
  ShieldCheck,
} from 'lucide-react';
import { buildServiceReadme, validateSubmission } from '../../lib/registry-submission.js';
import { buildPullRequestBody, buildServicesIndexRow, servicesIndexRowScript } from '../../lib/registry-index.js';

interface PRSubmissionModalProps {
  isOpen: boolean;
  onClose: () => void;
  manifest: ServiceManifest;
  yamlContent: string;
}

/**
 * Picks a heredoc delimiter that cannot terminate the body early. A manifest
 * description or body may contain a line equal to EOF/README_EOF; without a
 * unique delimiter the remaining generated script would run as shell commands.
 */
function uniqueHeredocDelimiter(base: string, contents: readonly string[]): string {
  const lines = new Set(contents.flatMap((content) => content.split(/\r?\n/)));
  let delimiter = base;
  let suffix = 2;
  while (lines.has(delimiter)) delimiter = `${base}_${suffix++}`;
  return delimiter;
}

export const PRSubmissionModal: React.FC<PRSubmissionModalProps> = ({
  isOpen,
  onClose,
  manifest,
  yamlContent,
}) => {

  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const closeButtonRef = React.useRef<HTMLButtonElement>(null);
  const titleId = React.useId();

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;
    // 原生模态约束Tab并隔离背景；清理覆盖关闭和StrictMode重挂载。
    dialog.showModal();
    closeButtonRef.current?.focus({ preventScroll: true });
    return () => dialog.close();
  }, [isOpen]);

  const handleClose = () => {
    // 在元素移除前关闭，浏览器才能把焦点还给本次实际打开弹窗的按钮。
    dialogRef.current?.close();
    onClose();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]'))
      .filter((element) => element.getClientRects().length > 0);
    const first = controls[0];
    const last = controls[controls.length - 1];
    // 原生Tab边界可能转向地址栏；首尾显式循环，保持连续的弹窗键盘操作。
    if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  };

  if (!isOpen) return null;

  // Never hand out a submission link for a manifest the official schema rejects.
  const validation = validateSubmission(manifest);

  // A long manifest does not fit in the link (GitHub answers 414); then the editor opens empty.
  const githubLink = registryNewFileLink(manifest.name, yamlContent);
  const githubNewFileUrl = githubLink.url;
  // The registry CI rejects services/<name>/ without a README.md next to service.yaml.
  const readmeContent = buildServiceReadme(manifest);

  // Contributors cannot push to gokite-ai/kite-x402-services, so the script works from a fork.
  const yamlDelimiter = uniqueHeredocDelimiter('EOF', [yamlContent]);
  const readmeDelimiter = uniqueHeredocDelimiter('README_EOF', [readmeContent]);
  const cliCommands = `# Requires the GitHub CLI, signed in (gh auth login).
# Without it: fork gokite-ai/kite-x402-services on github.com, clone your fork, and push there.

# 1. Fork the official Kite x402 registry and clone your fork
#    (origin = your fork, upstream = gokite-ai/kite-x402-services)
gh repo fork gokite-ai/kite-x402-services --clone
cd kite-x402-services

# 2. Branch from the latest upstream main, not your fork's possibly stale copy.
#    A service that is already listed is an update. The branch name is new each
#    time, so an older branch of yours for this service (from an earlier PR)
#    does not make the push fail.
git fetch upstream
if git cat-file -e upstream/main:services/${manifest.name}/service.yaml 2>/dev/null; then change=update; else change=add; fi
branch="$change-service-${manifest.name}-$(date +%Y%m%d%H%M%S)"
git checkout -b "$branch" upstream/main

# 3. Create service directory and paste service.yaml
mkdir -p services/${manifest.name}
cat << '${yamlDelimiter}' > services/${manifest.name}/service.yaml
${yamlContent}
${yamlDelimiter}
# The registry CI also requires a README.md next to service.yaml
cat << '${readmeDelimiter}' > services/${manifest.name}/README.md
${readmeContent}${readmeDelimiter}
git add services/${manifest.name}/README.md
# CONTRIBUTING.md: services/README.md has a row per service. A new service gets one;
# a listed one has its row brought up to date (status, network, endpoints)
${servicesIndexRowScript(manifest)}

# 4. Commit and push to your fork
# A service that is already listed keeps its own README.md; the generated one is only for new services.
if git cat-file -e upstream/main:services/${manifest.name}/README.md 2>/dev/null; then git checkout upstream/main -- services/${manifest.name}/README.md; fi
git add services/${manifest.name}/service.yaml
git commit -m "feat(services): $change ${manifest.name} manifest"
git push -u origin "$branch"

# 5. Open the pull request against the official registry (paste the PR body below)
gh pr create --repo gokite-ai/kite-x402-services --base main --head "$branch" --title "feat(services): $change ${manifest.name} manifest"`;

  // The registry's own PR template. The builder only checks the manifest, so every box stays for the author to tick.
  const prBody = buildPullRequestBody(manifest);

  return (
    <dialog
      ref={dialogRef}
      className="pr-submission-dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={handleKeyDown}
      onCancel={(event) => {
        event.preventDefault();
        handleClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        backdropFilter: 'blur(8px)',
        zIndex: 400,
        width: '100%',
        height: '100%',
        maxWidth: 'none',
        maxHeight: 'none',
        margin: 0,
        border: 0,
        color: 'inherit',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.5rem',
      }}
      onClick={handleClose}
    >
      <div
        className="glass-card"
        style={{
          width: '100%',
          maxWidth: '780px',
          maxHeight: '90vh',
          overflowY: 'auto',
          position: 'relative',
          padding: '2rem',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          type="button"
          ref={closeButtonRef}
          aria-label="Close submission guide"
          onClick={handleClose}
          style={{
            position: 'absolute',
            top: '1.5rem',
            right: '1.5rem',
            background: 'var(--bg-tertiary)',
            border: '1px solid var(--border-glass)',
            color: 'var(--text-secondary)',
            borderRadius: '50%',
            width: '32px',
            height: '32px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <X size={16} />
        </button>

        {/* Title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: 'var(--radius-md)',
              background: 'rgba(0, 245, 255, 0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--accent-cyan)',
            }}
          >
            <GitPullRequest size={22} />
          </div>
          <div>
            <h3 id={titleId} style={{ fontSize: '1.35rem', fontWeight: 800 }}>Submit Service to Kite Registry</h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Follow these instructions to submit your service manifest to <code>gokite-ai/kite-x402-services</code>
            </p>
          </div>
        </div>

        {!validation.valid ? (
          <div
            role="alert"
            style={{
              background: 'rgba(244, 63, 94, 0.08)',
              border: '1px solid rgba(244, 63, 94, 0.3)',
              borderRadius: 'var(--radius-md)',
              padding: '1rem 1.25rem',
              margin: '1.25rem 0',
              fontSize: '0.85rem',
            }}
          >
            <strong style={{ color: 'var(--accent-rose)' }}>
              Submission blocked: {validation.errors.length} schema issue(s)
            </strong>
            <p style={{ color: 'var(--text-secondary)', margin: '0.5rem 0' }}>
              The official registry CI rejects manifests that fail <code>service.schema.json</code>. Fix these in the builder first:
            </p>
            <ul style={{ margin: 0, paddingLeft: '1.25rem', fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>
              {validation.errors.map((err, i) => (
                <li key={i}>
                  {err.path || 'root'}: {err.message}
                </li>
              ))}
            </ul>
          </div>
        ) : (
        <>
        {/* Target Path Banner */}
        <div
          style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-glass)',
            borderRadius: 'var(--radius-md)',
            padding: '0.85rem 1.25rem',
            margin: '1.25rem 0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              REPOSITORY TARGET PATH
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.88rem', color: 'var(--accent-cyan)' }}>
              services/{manifest.name}/service.yaml
            </div>
          </div>

          <a
            href={githubNewFileUrl}
            target="_blank"
            rel="noreferrer"
            className="btn btn-primary"
            style={{ fontSize: '0.8rem', padding: '0.45rem 1rem' }}
          >
            <span>Open Direct GitHub PR</span>
            <ExternalLink size={14} />
          </a>
        </div>

        {/* Step-by-Step Instructions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Option A: Direct Web UI */}
          <div
            style={{
              background: 'rgba(0, 0, 0, 0.25)',
              border: '1px solid var(--border-glass)',
              borderRadius: 'var(--radius-md)',
              padding: '1rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.4rem' }}>
              <ShieldCheck size={16} color="var(--accent-emerald)" />
              <strong style={{ fontSize: '0.9rem' }}>Method 1: Direct GitHub Web Editor (Fastest)</strong>
            </div>
            {!githubLink.prefilled && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', fontSize: '0.82rem', color: 'var(--accent-amber)', margin: '0 0 0.5rem' }}>
                <span>
                  This manifest is too long for a GitHub link, so the editor opens with the filename only.
                  Copy the YAML and paste it there.
                </span>
                <ClipboardCopyButton text={yamlContent} label="Copy service.yaml" style={{ fontSize: '0.72rem', padding: '2px 8px' }} />
              </div>
            )}
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }}>
              Click the button above. GitHub will automatically open a fork editor with the target filename{' '}
              <code>services/{manifest.name}/service.yaml</code> and your validated YAML pre-filled.
              The registry CI also requires <code>services/{manifest.name}/README.md</code>, which this editor
              cannot create in the same step: before opening the pull request, add it to the same branch with
              GitHub's <em>Add file</em> button, using the README below. If this service is already listed, keep its README.md instead and edit its existing service.yaml on GitHub.
              In the table in <code>services/README.md</code>, add this row for a new service, or put it in place of
              the existing row of a listed one: <code>{buildServicesIndexRow(manifest)}</code>
            </p>
          </div>

          {/* Option B: Git CLI */}
          <div
            style={{
              background: 'rgba(0, 0, 0, 0.25)',
              border: '1px solid var(--border-glass)',
              borderRadius: 'var(--radius-md)',
              padding: '1rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Terminal size={16} color="var(--accent-purple)" />
                <strong style={{ fontSize: '0.9rem' }}>Method 2: Command Line Workflow</strong>
              </div>
              <ClipboardCopyButton text={cliCommands} label="Copy CLI Script" style={{ fontSize: '0.72rem', padding: '2px 8px' }} />
            </div>
            <pre
              className="code-block"
              style={{
                fontSize: '0.75rem',
                maxHeight: '140px',
                overflowY: 'auto',
                margin: 0,
              }}
            >
              {cliCommands}
            </pre>
          </div>

          {/* README required by the registry CI */}
          <div
            style={{
              background: 'rgba(0, 0, 0, 0.25)',
              border: '1px solid var(--border-glass)',
              borderRadius: 'var(--radius-md)',
              padding: '1rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <FileText size={16} color="var(--accent-emerald)" />
                <strong style={{ fontSize: '0.9rem' }}>services/{manifest.name}/README.md (required)</strong>
              </div>
              <ClipboardCopyButton text={readmeContent} label="Copy README" style={{ fontSize: '0.72rem', padding: '2px 8px' }} />
            </div>
            <pre
              className="code-block"
              style={{
                fontSize: '0.75rem',
                maxHeight: '120px',
                overflowY: 'auto',
                margin: 0,
              }}
            >
              {readmeContent}
            </pre>
          </div>

          {/* PR Description Template */}
          <div
            style={{
              background: 'rgba(0, 0, 0, 0.25)',
              border: '1px solid var(--border-glass)',
              borderRadius: 'var(--radius-md)',
              padding: '1rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <FileText size={16} color="var(--accent-cyan)" />
                <strong style={{ fontSize: '0.9rem' }}>Pull Request Description Template</strong>
              </div>
              <ClipboardCopyButton text={prBody} label="Copy PR Body" style={{ fontSize: '0.72rem', padding: '2px 8px' }} />
            </div>
            <pre
              className="code-block"
              style={{
                fontSize: '0.75rem',
                maxHeight: '120px',
                overflowY: 'auto',
                margin: 0,
              }}
            >
              {prBody}
            </pre>
          </div>
        </div>
        </>
        )}

        {/* Footer Actions */}
        <div style={{ marginTop: '1.5rem', display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
          <button type="button" className="btn btn-secondary" onClick={handleClose}>
            Close
          </button>
        </div>
      </div>
    </dialog>
  );
};
