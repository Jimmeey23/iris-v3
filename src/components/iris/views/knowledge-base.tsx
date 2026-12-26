"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { useAppStore } from "@/lib/iris/store";
import { KNOWLEDGE_ARTICLES, type KnowledgeArticle } from "@/lib/iris/knowledge-base-data";
import { searchArticles } from "@/lib/iris/knowledge-base/reader";
import { KB_GENERAL_SUBCATEGORY, groupKnowledgeArticles, withResolvedTaxonomy } from "@/lib/iris/knowledge-base/groups";
import { KB_CATEGORY_ORDER, KB_TAXONOMY, kbCategoryLabel, kbSubcategoryNames } from "@/lib/iris/knowledge-base/taxonomy";
import { TEMPLATE_MAP } from "@/lib/iris/templates";
import { knowledgeApi } from "@/lib/iris/library-api";
import { Stepper } from "@/components/iris/drilldown";
import { ArrowLeft, BookOpen, Film, Plus, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { type CodeLinks, CodeLinkContext } from "@/components/iris/views/knowledge-base/shared";
import { SearchResults, CategoryStep, SubcategoryStep, GuideStep } from "@/components/iris/views/knowledge-base/browse";
import { ArticleReader } from "@/components/iris/views/knowledge-base/article-reader";
import { EditArticleModal } from "@/components/iris/views/knowledge-base/edit-article";

/* ------------------------------------------------------------------ */
/* View                                                                */
/* ------------------------------------------------------------------ */

/**
 * Knowledge Base - a three-step drill-down: Category → Sub-category → Guide.
 *
 * Nothing is listed until a category and sub-category are chosen (search covers
 * every guide at any step). Opening a guide shows the reader: a working
 * checklist, what to say, when to escalate and the ticket forms to raise.
 */
const KnowledgeVideos = dynamic(() => import("./knowledge-videos"), {
  loading: () => <p role="status" className="p-4 text-sm text-muted-foreground">Loading tutorial library…</p>,
});

export function KnowledgeBaseView() {
  const section = useAppStore((s) => s.kbSection);
  const setSection = useAppStore((s) => s.setKbSection);
  return (
    <div className="mx-auto max-w-[1400px] space-y-4 p-4 sm:p-8">
      <h1 className="text-[22px] font-semibold tracking-tight">Knowledge Base</h1>
      <Tabs value={section} onValueChange={(v) => setSection(v === "videos" ? "videos" : "guides")}>
        <TabsList aria-label="Knowledge library">
          <TabsTrigger value="guides"><BookOpen />Written guides</TabsTrigger>
          <TabsTrigger value="videos"><Film />Video tutorials</TabsTrigger>
        </TabsList>
        <TabsContent value="guides"><KnowledgeArticles /></TabsContent>
        <TabsContent value="videos"><KnowledgeVideos /></TabsContent>
      </Tabs>
    </div>
  );
}

function KnowledgeArticles() {
  const dataVersion = useAppStore((st) => st.dataVersion);
  const tier = useAppStore((st) => st.currentUser?.tier);
  const kbArticleId = useAppStore((st) => st.kbArticleId);
  const setKbArticleId = useAppStore((st) => st.setKbArticleId);
  const nav = useAppStore((st) => st.kbNav);
  const setKbNav = useAppStore((st) => st.setKbNav);
  const openTemplate = useAppStore((st) => st.openTemplate);
  const canEdit = tier === "admin" || tier === "manager";

  // KNOWLEDGE_ARTICLES / TEMPLATE_MAP are hydrated in place from Neon; dataVersion re-reads them.
  const articles = React.useMemo(() => {
    void dataVersion;
    return KNOWLEDGE_ARTICLES.map(withResolvedTaxonomy);
  }, [dataVersion]);
  const groups = React.useMemo(() => groupKnowledgeArticles(articles), [articles]);
  const subcategoryTotal = groups.reduce((n, g) => n + g.subcategoryCount, 0);

  const [search, setSearch] = React.useState("");
  const [editing, setEditing] = React.useState<{ article: KnowledgeArticle; isNew: boolean } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const topRef = React.useRef<HTMLDivElement>(null);

  // Where we are in the drill-down. An open guide always sits in its own category / sub-category,
  // however it was reached (drill-down, search, a link in another guide, or a deep link).
  const activeArticle = kbArticleId ? (articles.find((a) => a.id === kbArticleId) ?? null) : null;
  const category = activeArticle ? activeArticle.category : nav.category;
  const subcategory = activeArticle ? (activeArticle.subcategory ?? null) : nav.subcategory;
  const catGroup = category ? (groups.find((g) => g.category === category) ?? null) : null;
  const subGroup = catGroup && subcategory ? (catGroup.subcategories.find((s) => s.subcategory === subcategory) ?? null) : null;
  const step: 1 | 2 | 3 | 4 = activeArticle ? 4 : subGroup ? 3 : catGroup ? 2 : 1;

  const q = search.trim();
  const results = React.useMemo(() => (q ? searchArticles(articles, q) : []), [articles, q]);

  // A newly opened guide starts at the top of the page.
  React.useEffect(() => {
    if (kbArticleId) topRef.current?.scrollIntoView({ block: "start" });
  }, [kbArticleId]);
  const scrollTop = () => requestAnimationFrame(() => topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));

  const go = (next: { category?: string | null; subcategory?: string | null }) => {
    setKbNav({ category: next.category ?? null, subcategory: next.subcategory ?? null });
    setKbArticleId(null);
    setSearch("");
    scrollTop();
  };
  const goHome = () => go({});
  const goCategory = (c: string) => go({ category: c });
  const goSubcategory = (c: string, s: string) => go({ category: c, subcategory: s });

  const openArticle = React.useCallback(
    (id: string) => {
      const a = articles.find((x) => x.id === id);
      if (a) setKbNav({ category: a.category, subcategory: a.subcategory ?? null });
      setKbArticleId(id);
    },
    [articles, setKbNav, setKbArticleId],
  );
  // Back goes to the search results when there is a query, otherwise to the guide's sub-category.
  const closeArticle = () => {
    if (activeArticle) setKbNav({ category: activeArticle.category, subcategory: activeArticle.subcategory ?? null });
    setKbArticleId(null);
    scrollTop();
  };

  const codeLinks = React.useMemo<CodeLinks>(() => {
    void dataVersion;
    const titles = new Map(articles.map((a) => [a.id, a.title]));
    return {
      isKnown: (code) => (code.startsWith("TPL-") ? Boolean(TEMPLATE_MAP[code]) : titles.has(code)),
      describe: (code) => (code.startsWith("TPL-") ? TEMPLATE_MAP[code]?.title : titles.get(code)),
      open: (code) => (code.startsWith("TPL-") ? openTemplate(code) : openArticle(code)),
    };
  }, [articles, dataVersion, openTemplate, openArticle]);

  const categoryOptions = React.useMemo(
    () => [...KB_CATEGORY_ORDER, ...groups.map((g) => g.category).filter((c) => !KB_CATEGORY_ORDER.includes(c))],
    [groups],
  );
  const subcategoriesFor = React.useCallback(
    (c: string) => {
      const inUse = groups.find((g) => g.category === c)?.subcategories.map((s) => s.subcategory) ?? [];
      return Array.from(new Set([...kbSubcategoryNames(c), ...inUse]));
    },
    [groups],
  );

  const run = async <T,>(fn: () => Promise<T>, okMsg: string): Promise<{ ok: true; value: T } | { ok: false }> => {
    setBusy(true);
    try {
      const value = await fn();
      toast.success(okMsg);
      return { ok: true, value };
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong");
      return { ok: false };
    } finally {
      setBusy(false);
    }
  };

  const handleSaveArticle = async (draft: KnowledgeArticle, isNew: boolean) => {
    const { id, ...body } = draft;
    const res = await run(
      () => (isNew ? knowledgeApi.create({ ...body, ...(id ? { id } : {}) }) : knowledgeApi.update(id, body)),
      isNew ? "Document created" : "Document saved",
    );
    if (!res.ok) return;
    setEditing(null);
    if (isNew) openArticle(res.value.id);
  };

  const handleNewArticle = (cat?: string, sub?: string) => {
    const categoryKey = cat ?? catGroup?.category ?? KB_TAXONOMY[0].key;
    const subcategoryName =
      sub ??
      (categoryKey === catGroup?.category ? subGroup?.subcategory : undefined) ??
      kbSubcategoryNames(categoryKey)[0] ??
      KB_GENERAL_SUBCATEGORY;
    setEditing({
      isNew: true,
      article: {
        id: "",
        title: "",
        category: categoryKey,
        subcategory: subcategoryName,
        summary: "",
        steps: [""],
        prevention: "",
        escalation: "",
        relatedTemplates: [],
        body: "",
        tags: [],
      },
    });
  };

  const handleDeleteArticle = async (id: string) => {
    if (!window.confirm(`Delete document ${id}? This cannot be undone.`)) return;
    const doc = articles.find((a) => a.id === id);
    const res = await run(() => knowledgeApi.remove(id), "Document deleted");
    if (!res.ok) return;
    setEditing(null);
    if (useAppStore.getState().kbArticleId === id) {
      // Land on the sub-category the deleted guide lived in.
      if (doc) setKbNav({ category: doc.category, subcategory: doc.subcategory ?? null });
      setKbArticleId(null);
    }
  };

  const handleDuplicate = async (a: KnowledgeArticle) => {
    const res = await run(() => knowledgeApi.duplicate(a), "Document duplicated");
    if (res.ok) openArticle(res.value.id);
  };

  const showTag = (tag: string) => {
    setSearch(tag);
    setKbArticleId(null);
    scrollTop();
  };

  return (
    <CodeLinkContext.Provider value={codeLinks}>
      <div ref={topRef} className="space-y-5 pt-2">
        <div className="flex items-end justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground mb-1">
              <BookOpen className="w-3 h-3" />
              {articles.length} guides · {groups.length} categories · {subcategoryTotal} sub-categories
            </div>
            <h2 className="text-lg font-semibold">Written guides</h2>
            <p className="text-[13px] text-muted-foreground mt-1 max-w-3xl">
              Pick a category, then a sub-category, then the guide that matches the situation. Every guide is a step-by-step checklist with
              what to say, when to escalate and the ticket form to raise.{canEdit ? " Managers can create, edit, duplicate and delete guides." : ""}
            </p>
          </div>
          {canEdit && (
            <Button className="h-8 text-[12px]" onClick={() => handleNewArticle()}>
              <Plus className="w-3 h-3 mr-1.5" />
              New Article
            </Button>
          )}
        </div>

        <Stepper
          ariaLabel="Knowledge base steps"
          step={q && step < 4 ? 0 : step}
          labels={[
            catGroup ? kbCategoryLabel(catGroup.category) : "Category",
            subGroup ? subGroup.subcategory : "Sub-category",
            activeArticle ? activeArticle.id : "Guide",
            "Work through it",
          ]}
          onStep={(n) => {
            if (n === 1) goHome();
            else if (n === 2 && catGroup) goCategory(catGroup.category);
            else if (n === 3 && catGroup && subGroup) goSubcategory(catGroup.category, subGroup.subcategory);
          }}
        />

        {step < 4 && (
          <div className="relative max-w-xl">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
            <Input
              placeholder="Search every guide - a symptom, situation or code, e.g. “AC red light”, “refund”, “TPL-034”"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 pl-8 pr-8 text-[12px]"
              aria-label="Search the knowledge base"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {q && step < 4 ? (
          <SearchResults results={results} query={q} onOpen={openArticle} onClear={() => setSearch("")} />
        ) : kbArticleId && !activeArticle ? (
          <MissingArticle id={kbArticleId} onBack={goHome} />
        ) : step === 1 ? (
          <CategoryStep groups={groups} articles={articles} onSelect={goCategory} />
        ) : step === 2 && catGroup ? (
          <SubcategoryStep
            group={catGroup}
            canEdit={canEdit}
            onBack={goHome}
            onSelect={(s) => goSubcategory(catGroup.category, s)}
            onNew={(s) => handleNewArticle(catGroup.category, s ?? undefined)}
          />
        ) : step === 3 && catGroup && subGroup ? (
          <GuideStep
            category={catGroup}
            group={subGroup}
            canEdit={canEdit}
            onBack={() => goCategory(catGroup.category)}
            onOpen={openArticle}
            onNew={() => handleNewArticle(catGroup.category, subGroup.subcategory)}
          />
        ) : activeArticle ? (
          <ArticleReader
            key={activeArticle.id}
            article={activeArticle}
            articles={articles}
            canEdit={canEdit}
            busy={busy}
            backLabel={q ? "Back to search results" : `Back to ${activeArticle.subcategory ?? kbCategoryLabel(activeArticle.category)}`}
            onBack={closeArticle}
            onOpenArticle={openArticle}
            onTag={showTag}
            onEdit={() => setEditing({ article: activeArticle, isNew: false })}
            onDuplicate={() => handleDuplicate(activeArticle)}
            onDelete={() => handleDeleteArticle(activeArticle.id)}
          />
        ) : null}
      </div>

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        {editing && (
          <EditArticleModal
            key={editing.article.id || "new"}
            article={editing.article}
            isNew={editing.isNew}
            categories={categoryOptions}
            subcategoriesFor={subcategoriesFor}
            busy={busy}
            onSave={(d) => handleSaveArticle(d, editing.isNew)}
            onCancel={() => setEditing(null)}
            onDelete={() => handleDeleteArticle(editing.article.id)}
          />
        )}
      </Dialog>
    </CodeLinkContext.Provider>
  );
}

function MissingArticle({ id, onBack }: { id: string; onBack: () => void }) {
  return (
    <div className="iris-card max-w-[720px] mx-auto text-center py-16 px-6">
      <BookOpen className="w-8 h-8 mx-auto text-muted-foreground mb-3" />
      <h2 className="text-[16px] font-semibold">Guide {id} isn’t available</h2>
      <p className="text-[13px] text-muted-foreground mt-1">It may have been deleted or renamed by a manager.</p>
      <Button variant="outline" className="h-8 text-[12px] mt-4" onClick={onBack}>
        <ArrowLeft className="w-3 h-3 mr-1.5" />
        Browse all categories
      </Button>
    </div>
  );
}
