import { describe, it, expect } from "vitest";
import { renderDiffHtml, DIFF_HTML_MAX_PATCH_BYTES, DIFF_HTML_AUTO_OPEN_LINES } from "./diff-render.js";

const SAMPLE_PATCH = `diff --git a/foo.txt b/foo.txt
index 5626abf..f719efd 100644
--- a/foo.txt
+++ b/foo.txt
@@ -1,2 +1,2 @@
-old line
+new line
 unchanged line
`;

describe("renderDiffHtml", () => {
  it("returns null for an empty patch", () => {
    expect(renderDiffHtml("", { projectName: "demo", stat: "" })).toBeNull();
  });

  it("returns null when the patch exceeds the byte cap", () => {
    const huge = "+".repeat(DIFF_HTML_MAX_PATCH_BYTES + 1);
    expect(renderDiffHtml(huge, { projectName: "demo", stat: "" })).toBeNull();
  });

  it("renders a real diff into a complete, self-contained document", () => {
    const html = renderDiffHtml(SAMPLE_PATCH, { projectName: "demo-project", stat: "foo.txt | 2 +-" });
    expect(html).not.toBeNull();
    const doc = html!;
    expect(doc).toContain('<meta name="viewport"');
    expect(doc).toContain("demo-project");
    expect(doc).toContain("1 file · +1 −1");
    expect(doc).toContain('<details class="file" id="f0" open>');
    expect(doc).toContain('<a href="#f0" data-t="f0">');
    expect(doc).toContain('<div class="ln add">');
    expect(doc).toContain('<div class="ln del">');
    expect(doc).toContain("Expand all");
  });

  it("starts big files collapsed unless expandAll is set", () => {
    const n = DIFF_HTML_AUTO_OPEN_LINES + 1;
    const big = `diff --git a/big.txt b/big.txt
new file mode 100644
index 0000000..1111111
--- /dev/null
+++ b/big.txt
@@ -0,0 +1,${n} @@
${Array.from({ length: n }, (_, i) => `+line ${i}`).join("\n")}
`;
    const collapsed = renderDiffHtml(big, { projectName: "demo", stat: "" })!;
    expect(collapsed).toContain('<details class="file" id="f0">');
    expect(collapsed).toContain('<span class="tag new">new</span>');
    const expanded = renderDiffHtml(big, { projectName: "demo", stat: "", expandAll: true })!;
    expect(expanded).toContain('<details class="file" id="f0" open>');
  });

  it("escapes diff content and file names", () => {
    const patch = `diff --git a/x<i>.html b/x<i>.html
index 5626abf..f719efd 100644
--- a/x<i>.html
+++ b/x<i>.html
@@ -1 +1 @@
-<b>old</b> & co
+<script>alert(1)</script>
`;
    const html = renderDiffHtml(patch, { projectName: "demo", stat: "" })!;
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&amp; co");
    expect(html).toContain("x&lt;i&gt;.html");
  });

  it("never references an external network resource", () => {
    const html = renderDiffHtml(SAMPLE_PATCH, { projectName: "demo", stat: "" })!;
    expect(html).not.toMatch(/https?:\/\//);
  });

  it("escapes an untrusted project name and stat", () => {
    const html = renderDiffHtml(SAMPLE_PATCH, { projectName: "<script>x</script>", stat: "a<b>.txt | 1 +" })!;
    expect(html).not.toContain("<script>x</script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("a&lt;b&gt;.txt");
  });
});
