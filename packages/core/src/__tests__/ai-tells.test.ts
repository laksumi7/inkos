import { describe, it, expect } from "vitest";
import { analyzeAITells } from "../agents/ai-tells.js";

describe("analyzeAITells", () => {
  it("returns no issues for varied paragraph lengths", () => {
    const content = [
      "짧은 문단이다.",
      "",
      "이것은 중간 길이의 문단으로, 묘사적인 내용을 담고 있어 문단을 조금 더 길게 만든다.",
      "",
      "아주 긴 문단이다. 이 문단은 다양한 장면과 인물을 묘사하는 방대한 내용을 담고 있다. 등장인물들은 이곳에서 미래의 계획과 현재의困境에 대해 격렬하게 논쟁했다. 그들은 눈앞의 문제를 해결할 방법을 찾아야 했다. 결국 그들은 서로의 입장을 존중하면서도 각자의 길을 가기로 합의했고, 그 선택은 앞으로의 이야기를 크게 바꾸게 된다.",
    ].join("\n");

    const result = analyzeAITells(content);
    const paraIssues = result.issues.filter((i) => i.category === "Paragraph uniformity");
    expect(paraIssues).toHaveLength(0);
  });

  it("detects uniform paragraph lengths (dim 20)", () => {
    // Generate paragraphs of nearly identical length
    const para = "이것은 테스트용 문단의 내용이다. 길이가 거의 같다.";
    const content = [para, "", para, "", para, "", para].join("\n");

    const result = analyzeAITells(content);
    const paraIssues = result.issues.filter((i) => i.category === "Paragraph uniformity");
    expect(paraIssues.length).toBeGreaterThan(0);
    expect(paraIssues[0]!.severity).toBe("warning");
  });

  it("detects high hedge word density (dim 21)", () => {
    const content = [
      "그는 아마도 이 일이 어쩌면 잘못되었다고 생각했다.",
      "",
      "어쩌면 그는 아마도 확인해야 했다. 무언가가 거기에 있었다.",
      "",
      "일종의 착각일 것이다. 아마도 바람 소리였을 것이다. 뭔가 확신하기 어려웠다.",
    ].join("\n");

    const result = analyzeAITells(content);
    const hedgeIssues = result.issues.filter((i) => i.category === "Hedge density");
    expect(hedgeIssues.length).toBeGreaterThan(0);
  });

  it("detects formulaic transition repetition (dim 22)", () => {
    const content = [
      "첫 번째 단락이다. 그러나 일은 단순하지 않았다.",
      "",
      "두 번째 단락이다. 그러나 그는 포기하지 않았다.",
      "",
      "세 번째 단락이다. 그러나 운명은 사람을 놀리는 법이다.",
    ].join("\n");

    const result = analyzeAITells(content);
    const transIssues = result.issues.filter((i) => i.category === "Formulaic transitions");
    expect(transIssues.length).toBeGreaterThan(0);
    expect(transIssues[0]!.description).toContain("그러나");
  });

  it("detects list-like sentence structure (dim 23)", () => {
    const content = [
      "그는 먼 산봉우리를 보았다. 그는 발밑의 절벽을 보았다. 그는 곁의 동료를 보았다. 그는 손에 든 검을 보았다.",
    ].join("\n");

    const result = analyzeAITells(content);
    const listIssues = result.issues.filter((i) => i.category === "List-like structure");
    expect(listIssues.length).toBeGreaterThan(0);
    expect(listIssues[0]!.severity).toBe("info");
  });

  it("returns no issues for content with fewer than 3 paragraphs", () => {
    const content = "한 문단뿐인 텍스트다.";
    const result = analyzeAITells(content);
    expect(result.issues).toHaveLength(0);
  });
});
