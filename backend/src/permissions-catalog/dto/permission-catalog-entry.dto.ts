import { ApiProperty } from "@nestjs/swagger";

// PermissionCatalogEntry (M06-03, GAP-02 phương án B, đã quyết định) — một
// dòng catalog: { module, action }. Không có trường `granted`: catalog
// không có ngữ cảnh role nào nên `granted` không có giá trị đúng/sai nào
// có nghĩa (schema `PermissionEntry` với `granted` giữ nguyên cho ma trận
// của một role — `GET /roles/{roleId}/permissions` của M06-02).
export class PermissionCatalogEntry {
  @ApiProperty({ example: "products" })
  module!: string;

  @ApiProperty({ example: "create" })
  action!: string;
}
