import { mkdir, readFile, writeFile } from "fs/promises";

const openapi = JSON.parse(
  await readFile(new URL("../openapi.json", import.meta.url), "utf-8")
);

const targetDirectory = "src/lib/spotify/model";

async function generateSpotifyClient() {
  console.log("\nLaunched generate-spotify-client script");
  console.log("Generating Spotify client from OpenApi spec file...\n");
  await mkdir(targetDirectory, { recursive: true }); // Generate target directory

  const schemas = openapi.components.schemas;
  const typesToGenerate = Object.keys(schemas);

  await Promise.all(
    typesToGenerate.map((typeName) => generateType(typeName, schemas[typeName]))
  );
}

function generateType(typeName, typeSchema) {
  console.log(`Generating type ${typeName}...`);

  const generatedCode = getGeneratedCode(typeName, typeSchema);

  return writeFile(`${targetDirectory}/${typeName}.ts`, generatedCode);
}

function getGeneratedCode(typeName, typeSchema) {
  // Les types référencés via `$ref` sont collectés pendant la génération,
  // dans l'ordre de première apparition, pour produire les imports.
  const imports = new Set();
  const generatedType = getGeneratedType(typeSchema, imports);

  imports.delete(typeName); // pas d'auto-import pour les types récursifs
  const importLines = [...imports].map(
    (name) => `import { ${name} } from "./${name}";`
  );
  const header = importLines.length ? importLines.join("\n") + "\n\n" : "";

  return `${header}export type ${typeName} = ${generatedType};\n`;
}

function getRefName(ref) {
  // "#/components/schemas/Key" -> "Key"
  return ref.split("/").pop();
}

function indent(level) {
  return "  ".repeat(level);
}

// Entoure un type composé de parenthèses pour qu'il reste correct
// lorsqu'on lui applique `[]` (ex : `(A | B)[]` et non `A | B[]`).
function wrapIfComposite(type) {
  return /[|&]/.test(type) && !/^[{(]/.test(type) ? `(${type})` : type;
}

function getGeneratedType(typeSchema, imports, level = 0) {
  if (!typeSchema) return "unknown";

  // Référence vers un autre type de la spécification
  if (typeSchema.$ref) {
    const refName = getRefName(typeSchema.$ref);
    imports.add(refName);
    return refName;
  }

  // Intersection de types
  if (typeSchema.allOf) {
    return typeSchema.allOf
      .map((subSchema) =>
        wrapIfComposite(getGeneratedType(subSchema, imports, level))
      )
      .join(" & ");
  }

  // Union de types
  const union = typeSchema.oneOf ?? typeSchema.anyOf;
  if (union) {
    const members = union.map((subSchema) =>
      getGeneratedType(subSchema, imports, level)
    );
    return `(${members.join(" | ")})`;
  }

  // Énumérations
  if (typeSchema.enum) {
    return typeSchema.enum.map((value) => JSON.stringify(value)).join(" | ");
  }

  const schemaType = typeSchema.type;

  switch (schemaType) {
    case "number":
    case "integer":
      return "number";
    case "string":
      return "string";
    case "boolean":
      return "boolean";
    case "array":
      return `${wrapIfComposite(
        getGeneratedType(typeSchema.items, imports, level)
      )}[]`;
    case "object":
      return getGeneratedObjectType(typeSchema, imports, level);
    default:
      return "unknown";
  }
}

function getGeneratedObjectType(typeSchema, imports, level) {
  if (!typeSchema.properties) {
    // Certains objets n'ont pas de champ `properties`
    const { additionalProperties } = typeSchema;
    if (additionalProperties && typeof additionalProperties === "object") {
      return `Record<string, ${getGeneratedType(
        additionalProperties,
        imports,
        level
      )}>`;
    }
    return "Record<string, unknown>";
  }

  const required = new Set(typeSchema.required ?? []);
  const lines = Object.entries(typeSchema.properties).map(
    ([propertyName, propertySchema]) => {
      const optional = required.has(propertyName) ? "" : "?";
      const key = /^[A-Za-z_$][\w$]*$/.test(propertyName)
        ? propertyName
        : JSON.stringify(propertyName);
      const propertyType = getGeneratedType(propertySchema, imports, level + 1);
      return `${indent(level + 1)}${key}${optional}: ${propertyType};`;
    }
  );

  return `{\n${lines.join("\n")}\n${indent(level)}}`;
}

generateSpotifyClient();
