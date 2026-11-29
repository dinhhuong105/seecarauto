import { Injectable } from "@nestjs/common";
import { PermissionService } from "../permissions/permission.service";
import type { PermissionCatalogEntry } from "./dto/permission-catalog-entry.dto";

// PermissionsCatalogService (M06-03, Pha 1) — thin read layer over the
// M02-06 catalog. Reads the catalog ONLY through
// PermissionService.getCatalogCodes() (sorted `module.action` strings from
// the DB, unknown codes included); never hard-codes the 39-code list and
// never rewrites the read logic. A DB failure surfaces as 503 from
// getCatalogCodes() (fail-closed, RB-04/FIX-02) — this service never turns
// a DB error into an empty catalog.
@Injectable()
export class PermissionsCatalogService {
  constructor(private readonly permissions: PermissionService) {}

  async listCatalog(): Promise<PermissionCatalogEntry[]> {
    const codes = await this.permissions.getCatalogCodes();
    return codes.map((code) => {
      // Split on the FIRST dot only: module/action values come from
      // separate DB columns, so the joined string always carries exactly
      // the module before the first dot and the rest as the action.
      const dot = code.indexOf(".");
      return { module: code.slice(0, dot), action: code.slice(dot + 1) };
    });
  }
}
