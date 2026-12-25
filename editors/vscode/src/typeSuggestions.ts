export type GcssPrimitiveType =
  | "Color"
  | "Length"
  | "Number"
  | "Integer"
  | "Float"
  | "String"
  | "Boolean"
  | "Map"
  | "List"
  | "Any"
  | "style";

export interface DeclaredVariable {
  name: string; // includes leading `$`
  type?: string;
  valuePreview?: string;
  isPublic: boolean;
  line: number;
}

export interface DeclaredTypeAlias {
  name: string;
  definition: string;
  literalValues: string[];
}

export interface DeclaredEnum {
  name: string;
  members: Array<{ name: string; value: string }>;
}

export interface DeclaredMixin {
  name: string;
  params: string;
  isPublic: boolean;
}

export interface DeclaredFunction {
  name: string;
  params: string;
  returnType?: string;
  isPublic: boolean;
}

export interface ModuleSymbolTable {
  variables: DeclaredVariable[];
  types: DeclaredTypeAlias[];
  enums: DeclaredEnum[];
  mixins: DeclaredMixin[];
  functions: DeclaredFunction[];
}

export interface TypeSuggestionItem {
  label: string;
  kind: "type" | "variable" | "value" | "mixin" | "function" | "enum" | "module" | "snippet";
  detail: string;
  documentation?: string;
  insertText?: string;
  sortText: string;
}

export const GCSS_BUILTIN_TYPES: ReadonlyArray<{ name: GcssPrimitiveType; detail: string }> = [
  { name: "Color", detail: "CSS color value (hex, rgb, hsl, oklch, named)" },
  { name: "Length", detail: "CSS length dimension (px, rem, em, %, vw, vh)" },
  { name: "Number", detail: "Numeric value (integer or float)" },
  { name: "Integer", detail: "Whole number value" },
  { name: "Float", detail: "Floating-point numeric value" },
  { name: "String", detail: "Quoted or unquoted text value" },
  { name: "Boolean", detail: "true or false" },
  { name: "Map", detail: "Key-value record { key: value }" },
  { name: "List", detail: "Ordered list [item1, item2]" },
  { name: "Any", detail: "Accepts any value type" },
  { name: "style", detail: "Reusable declaration block for @emit" },
];

export const GCSS_NATIVE_MODULES: ReadonlyArray<string> = [
  "gcss:math",
  "gcss:string",
  "gcss:map",
  "gcss:list",
  "gcss:color",
  "gcss:path",
  "gcss:meta",
  "gcss:css",
  "gcss:unit",
  "gcss:regex",
  "gcss:selector",
  "gcss:media",
  "gcss:supports",
  "gcss:fn",
  "gcss:url",
];

const PROPERTY_TYPE_MAP: Readonly<Record<string, string[]>> = {
  color: ["Color"],
  "background-color": ["Color"],
  "border-color": ["Color"],
  "border-top-color": ["Color"],
  "border-right-color": ["Color"],
  "border-bottom-color": ["Color"],
  "border-left-color": ["Color"],
  "outline-color": ["Color"],
  fill: ["Color"],
  stroke: ["Color"],
  "caret-color": ["Color"],
  "accent-color": ["Color"],
  "text-decoration-color": ["Color"],
  "column-rule-color": ["Color"],
  background: ["Color", "String"],
  border: ["Length", "Color"],
  "box-shadow": ["Color", "Length"],
  padding: ["Length"],
  "padding-top": ["Length"],
  "padding-right": ["Length"],
  "padding-bottom": ["Length"],
  "padding-left": ["Length"],
  "padding-inline": ["Length"],
  "padding-block": ["Length"],
  margin: ["Length"],
  "margin-top": ["Length"],
  "margin-right": ["Length"],
  "margin-bottom": ["Length"],
  "margin-left": ["Length"],
  "margin-inline": ["Length"],
  "margin-block": ["Length"],
  gap: ["Length"],
  "row-gap": ["Length"],
  "column-gap": ["Length"],
  width: ["Length"],
  height: ["Length"],
  "min-width": ["Length"],
  "min-height": ["Length"],
  "max-width": ["Length"],
  "max-height": ["Length"],
  "inline-size": ["Length"],
  "block-size": ["Length"],
  top: ["Length"],
  right: ["Length"],
  bottom: ["Length"],
  left: ["Length"],
  inset: ["Length"],
  "font-size": ["Length"],
  "border-radius": ["Length"],
  "border-width": ["Length"],
  "outline-width": ["Length"],
  "outline-offset": ["Length"],
  "letter-spacing": ["Length"],
  "line-height": ["Number", "Float", "Length"],
  opacity: ["Number", "Float"],
  "z-index": ["Integer", "Number"],
  order: ["Integer", "Number"],
  flex: ["Number", "Length"],
  "flex-grow": ["Number", "Integer"],
  "flex-shrink": ["Number", "Integer"],
  "font-weight": ["Integer", "Number", "String"],
  "font-family": ["String", "List"],
  content: ["String"],
  display: ["String"],
  position: ["String"],
  "transition-duration": ["Length", "Number"],
  "animation-duration": ["Length", "Number"],
};

/** Maps a CSS property name to the most appropriate GCSS type name. */
export function inferTypeForCssProperty(propertyName: string): string {
  const types = PROPERTY_TYPE_MAP[propertyName.trim().toLowerCase()];
  return types?.[0] ?? "Any";
}

/** Returns a valid default literal value for a GCSS type name. */
export function defaultValueForType(typeName: string): string {
  switch (typeName.toLowerCase()) {
    case "color":
      return "#000000";
    case "length":
      return "0px";
    case "integer":
      return "0";
    case "number":
    case "float":
      return "1";
    case "boolean":
      return "false";
    case "string":
      return '""';
    case "map":
      return "{}";
    case "list":
      return "[]";
    case "style":
      return "{}";
    default:
      return "0";
  }
}

/** Parses variables, types, enums, mixins, and functions from a `.gcss` or `_*.gcss` source. */
export function extractModuleSymbols(source: string): ModuleSymbolTable {
  const variables: DeclaredVariable[] = [];
  const types: DeclaredTypeAlias[] = [];
  const enums: DeclaredEnum[] = [];
  const mixins: DeclaredMixin[] = [];
  const functions: DeclaredFunction[] = [];

  const lines = source.replace(/\r\n/g, "\n").split("\n");

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("//")) continue;

    // @public / variable declaration: [$name]: [Type] = [value];
    const varMatch =
      /^(@public\s+)?(\$[A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(?:([A-Za-z_][A-Za-z0-9_<>|,\s]*?)\s*=\s*)?([^;]+);?/.exec(
        trimmed,
      );
    if (varMatch && !trimmed.startsWith("$enum ")) {
      const isPublic = Boolean(varMatch[1]);
      const name = varMatch[2];
      const rawType = varMatch[3]?.trim();
      const valuePreview = varMatch[4]?.replace(/\s*!default\s*$/i, "").trim();
      if (!variables.some((v) => v.name === name)) {
        variables.push({
          name,
          type: rawType || inferLiteralType(valuePreview),
          valuePreview,
          isPublic,
          line: i,
        });
      }
      continue;
    }

    // @type Name = ...;
    const typeMatch = /^(?:@public\s+)?@type\s+([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*([^;]+);?/.exec(
      trimmed,
    );
    if (typeMatch) {
      const def = typeMatch[2].trim();
      const literalValues = Array.from(def.matchAll(/"([^"]+)"|'([^']+)'/g)).map(
        (m) => `"${m[1] ?? m[2]}"`,
      );
      types.push({
        name: typeMatch[1],
        definition: def,
        literalValues,
      });
      continue;
    }

    // $enum Size { sm: 4px, md: 8px, lg: 16px };
    const enumMatch = /^(?:@public\s+)?\$enum\s+([A-Za-z_][A-Za-z0-9_-]*)\s*\{([^}]*)\}/.exec(
      trimmed,
    );
    if (enumMatch) {
      const members: Array<{ name: string; value: string }> = [];
      for (const part of enumMatch[2].split(",")) {
        const kv = /^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.+?)\s*$/.exec(part);
        if (kv) {
          members.push({ name: kv[1], value: kv[2] });
        }
      }
      enums.push({ name: enumMatch[1], members });
      continue;
    }

    // @mixin name(...)
    const mixinMatch = /^(@public\s+)?@mixin\s+([A-Za-z_][A-Za-z0-9_-]*)\s*(\([^)]*\))?/.exec(
      trimmed,
    );
    if (mixinMatch) {
      mixins.push({
        name: mixinMatch[2],
        params: mixinMatch[3] ?? "()",
        isPublic: Boolean(mixinMatch[1]),
      });
      continue;
    }

    // @function name(...): ReturnType
    const fnMatch =
      /^(@public\s+)?@function\s+([A-Za-z_][A-Za-z0-9_-]*)\s*(\([^)]*\))(?:\s*:\s*([A-Za-z_][A-Za-z0-9_<>]*))?/.exec(
        trimmed,
      );
    if (fnMatch) {
      functions.push({
        name: fnMatch[2],
        params: fnMatch[3],
        returnType: fnMatch[4],
        isPublic: Boolean(fnMatch[1]),
      });
    }
  }

  return { variables, types, enums, mixins, functions };
}

function inferLiteralType(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const v = value.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(v) || /^(?:rgb|rgba|hsl|hsla|oklch|oklab|hwb|color-mix)\(/i.test(v)) {
    return "Color";
  }
  if (/^-?\d+(?:\.\d+)?(?:px|rem|em|vw|vh|vmin|vmax|ch|ex|%|cm|mm|in|pt|pc|dvh|svh|lvh|cqi|cqb)$/i.test(v)) {
    return "Length";
  }
  if (/^-?\d+$/.test(v)) return "Integer";
  if (/^-?\d+\.\d+$/.test(v)) return "Float";
  if (v === "true" || v === "false") return "Boolean";
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return "String";
  }
  if (v.startsWith("{")) return "Map";
  if (v.startsWith("[")) return "List";
  return undefined;
}

function typesMatch(actual: string | undefined, expectedList: string[]): boolean {
  if (!actual || expectedList.length === 0) return false;
  const a = actual.trim().toLowerCase();
  return expectedList.some((exp) => {
    const e = exp.toLowerCase();
    if (a === e || a === "any") return true;
    if (e === "number" && (a === "integer" || a === "float")) return true;
    if (e === "float" && a === "integer") return true;
    return false;
  });
}

function valueSnippetsForType(typeName: string): TypeSuggestionItem[] {
  switch (typeName.toLowerCase()) {
    case "color":
      return [
        { label: "#2563eb", kind: "value", detail: "Color (hex)", sortText: "1_color_hex" },
        { label: "rgb()", kind: "snippet", detail: "Color function", insertText: "rgb($1, $2, $3)", sortText: "1_color_rgb" },
        { label: "oklch()", kind: "snippet", detail: "Color function", insertText: "oklch($1 $2 $3)", sortText: "1_color_oklch" },
        { label: "color-mix()", kind: "snippet", detail: "CSS color-mix()", insertText: "color-mix(in oklch, $1 80%, $2)", sortText: "1_color_mix" },
      ];
    case "length":
      return ["0px", "4px", "8px", "12px", "16px", "24px", "1rem", "100%"].map((v, i) => ({
        label: v,
        kind: "value",
        detail: "Length",
        sortText: `1_len_${i}`,
      }));
    case "boolean":
      return [
        { label: "true", kind: "value", detail: "Boolean", sortText: "0_bool_1" },
        { label: "false", kind: "value", detail: "Boolean", sortText: "0_bool_2" },
      ];
    case "integer":
    case "number":
    case "float":
      return ["0", "1", "2", "4", "8", "100"].map((v, i) => ({
        label: v,
        kind: "value",
        detail: typeName,
        sortText: `1_num_${i}`,
      }));
    case "map":
      return [
        { label: "{ key: value }", kind: "snippet", detail: "Map literal", insertText: "{ $1: $2 }", sortText: "1_map" },
      ];
    case "list":
      return [
        { label: "[item1, item2]", kind: "snippet", detail: "List literal", insertText: "[$1, $2]", sortText: "1_list" },
      ];
    default:
      return [];
  }
}

/**
 * Generates type-aware completions for variables, types, enums, mixins,
 * native modules, and property-matched values.
 */
export function getTypeBasedSuggestions(params: {
  source: string;
  line: number;
  character: number;
  importedSymbols?: ModuleSymbolTable[];
  localModules?: string[];
}): TypeSuggestionItem[] {
  const { source, line, character, importedSymbols = [], localModules = [] } = params;
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  if (line < 0 || line >= lines.length) return [];

  const linePrefix = lines[line].slice(0, character);
  const currentSymbols = extractModuleSymbols(source);
  const allVars = [...currentSymbols.variables];
  const allTypes = [...currentSymbols.types];
  const allEnums = [...currentSymbols.enums];
  const allMixins = [...currentSymbols.mixins];
  const allFunctions = [...currentSymbols.functions];

  for (const mod of importedSymbols) {
    for (const v of mod.variables) {
      if (v.isPublic && !allVars.some((x) => x.name === v.name)) allVars.push(v);
    }
    for (const t of mod.types) {
      if (!allTypes.some((x) => x.name === t.name)) allTypes.push(t);
    }
    for (const e of mod.enums) {
      if (!allEnums.some((x) => x.name === e.name)) allEnums.push(e);
    }
    for (const m of mod.mixins) {
      if (m.isPublic && !allMixins.some((x) => x.name === m.name)) allMixins.push(m);
    }
    for (const f of mod.functions) {
      if (f.isPublic && !allFunctions.some((x) => x.name === f.name)) allFunctions.push(f);
    }
  }

  const items: TypeSuggestionItem[] = [];

  // 1. Inside `@use "..."`: suggest native modules and local `_name.gcss` / `name.gcss` modules.
  if (/@(?:use|forward)\s+["'][^"']*$/.test(linePrefix)) {
    for (const mod of GCSS_NATIVE_MODULES) {
      items.push({
        label: mod,
        kind: "module",
        detail: "GCSS native module",
        sortText: `0_mod_${mod}`,
      });
    }
    for (const rel of localModules) {
      items.push({
        label: rel,
        kind: "module",
        detail: "Local GCSS module",
        sortText: `1_local_${rel}`,
      });
    }
    return items;
  }

  // 2. Inside `@include ...`: suggest matching mixins.
  if (/@include\s+[A-Za-z0-9_-]*$/.test(linePrefix)) {
    for (const m of allMixins) {
      items.push({
        label: m.name,
        kind: "mixin",
        detail: `@mixin ${m.name}${m.params}`,
        insertText: `${m.name}()`,
        sortText: `0_mixin_${m.name}`,
      });
    }
    return items;
  }

  // 3. After `:` in a variable declaration (`$brand: |` or `@public $brand: C|`): suggest types.
  if (/^\s*(?:@public\s+)?\$[A-Za-z_][A-Za-z0-9_-]*\s*:\s*[A-Za-z0-9_<>,\s]*$/.test(linePrefix)) {
    for (const t of GCSS_BUILTIN_TYPES) {
      items.push({
        label: t.name,
        kind: "type",
        detail: t.detail,
        sortText: `0_type_${t.name}`,
      });
    }
    for (const alias of allTypes) {
      items.push({
        label: alias.name,
        kind: "type",
        detail: `@type ${alias.name} = ${alias.definition}`,
        sortText: `0_alias_${alias.name}`,
      });
    }
    for (const en of allEnums) {
      items.push({
        label: en.name,
        kind: "enum",
        detail: `$enum ${en.name}`,
        sortText: `0_enum_${en.name}`,
      });
    }
    return items;
  }

  // 4. After `=` in a typed variable declaration (`$brand: Color = |`): type-matched values & vars.
  const varAssignMatch =
    /^\s*(?:@public\s+)?\$[A-Za-z_][A-Za-z0-9_-]*\s*:\s*([A-Za-z_][A-Za-z0-9_<>]*)\s*=\s*([^;]*)$/.exec(
      linePrefix,
    );
  if (varAssignMatch) {
    const declaredType = varAssignMatch[1].trim();
    const alias = allTypes.find((t) => t.name === declaredType);
    if (alias && alias.literalValues.length > 0) {
      for (const lit of alias.literalValues) {
        items.push({
          label: lit,
          kind: "value",
          detail: `${alias.name} literal`,
          sortText: `0_lit_${lit}`,
        });
      }
    }

    for (const v of allVars) {
      const matched = typesMatch(v.type, [declaredType]);
      items.push({
        label: v.name,
        kind: "variable",
        detail: formatVarDetail(v),
        sortText: `${matched ? "0" : "2"}_var_${v.name}`,
      });
    }

    items.push(...valueSnippetsForType(declaredType));
    return items;
  }

  // 5. Inside a CSS property value (`color: |`, `padding: |`, etc.): prioritize matching-type variables.
  const propMatch = /^\s*([a-z-]+)\s*:\s*([^;]*)$/i.exec(linePrefix);
  if (propMatch && !propMatch[1].startsWith("$")) {
    const propName = propMatch[1].toLowerCase();
    const expectedTypes = PROPERTY_TYPE_MAP[propName] ?? [];

    for (const v of allVars) {
      const matched = typesMatch(v.type, expectedTypes);
      items.push({
        label: v.name,
        kind: "variable",
        detail: matched ? `${formatVarDetail(v)} (matches ${propName})` : formatVarDetail(v),
        documentation: v.valuePreview ? `Value: \`${v.valuePreview}\`` : undefined,
        sortText: `${matched ? "0" : "2"}_var_${v.name}`,
      });
    }

    for (const en of allEnums) {
      for (const mem of en.members) {
        items.push({
          label: `$${en.name}.${mem.name}`,
          kind: "enum",
          detail: `${en.name}.${mem.name} (${mem.value})`,
          sortText: `1_enum_${en.name}_${mem.name}`,
        });
      }
    }

    for (const fn of allFunctions) {
      const matched = typesMatch(fn.returnType, expectedTypes);
      items.push({
        label: `${fn.name}()`,
        kind: "function",
        detail: `@function ${fn.name}${fn.params}${fn.returnType ? `: ${fn.returnType}` : ""}`,
        sortText: `${matched ? "0" : "2"}_fn_${fn.name}`,
      });
    }

    return items;
  }

  // 6. When typing `$` anywhere else: suggest all variables and enum members in scope.
  if (/\$[A-Za-z0-9_.-]*$/.test(linePrefix)) {
    for (const v of allVars) {
      items.push({
        label: v.name,
        kind: "variable",
        detail: formatVarDetail(v),
        sortText: `0_var_${v.name}`,
      });
    }
    for (const en of allEnums) {
      for (const mem of en.members) {
        items.push({
          label: `$${en.name}.${mem.name}`,
          kind: "enum",
          detail: `${en.name}.${mem.name} (${mem.value})`,
          sortText: `1_enum_${en.name}_${mem.name}`,
        });
      }
    }
  }

  return items;
}

function formatVarDetail(v: DeclaredVariable): string {
  const parts: string[] = [];
  if (v.type) parts.push(v.type);
  if (v.valuePreview) parts.push(v.valuePreview);
  return parts.length > 0 ? parts.join(" = ") : "variable";
}
