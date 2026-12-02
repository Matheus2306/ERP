using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Erp.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class SuppliersAndPurchaseDrafts : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "suppliers",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Code = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    Name = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    CreatedById = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    InactivatedById = table.Column<Guid>(type: "uuid", nullable: true),
                    InactivatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_suppliers", x => x.Id);
                    table.CheckConstraint("ck_suppliers_inactivation", " (\"InactivatedAt\" IS NULL) = (\"InactivatedById\" IS NULL) ");
                    table.ForeignKey(
                        name: "FK_suppliers_erp_users_CreatedById",
                        column: x => x.CreatedById,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_suppliers_erp_users_InactivatedById",
                        column: x => x.InactivatedById,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "purchases",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    SupplierId = table.Column<Guid>(type: "uuid", nullable: false),
                    SupplierCode = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    SupplierName = table.Column<string>(type: "character varying(120)", maxLength: 120, nullable: false),
                    Reference = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    Status = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                    CreatedById = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_purchases", x => x.Id);
                    table.CheckConstraint("ck_purchases_status", "\"Status\" = 'draft'");
                    table.ForeignKey(
                        name: "FK_purchases_erp_users_CreatedById",
                        column: x => x.CreatedById,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_purchases_suppliers_SupplierId",
                        column: x => x.SupplierId,
                        principalTable: "suppliers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_purchases_CreatedById",
                table: "purchases",
                column: "CreatedById");

            migrationBuilder.CreateIndex(
                name: "IX_purchases_SupplierId_CreatedAt_Id",
                table: "purchases",
                columns: new[] { "SupplierId", "CreatedAt", "Id" });

            migrationBuilder.CreateIndex(
                name: "IX_suppliers_CreatedById",
                table: "suppliers",
                column: "CreatedById");

            migrationBuilder.CreateIndex(
                name: "IX_suppliers_InactivatedById",
                table: "suppliers",
                column: "InactivatedById");

            migrationBuilder.CreateIndex(
                name: "ux_suppliers_code",
                table: "suppliers",
                column: "Code",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM suppliers) THEN
                        RAISE EXCEPTION 'Restaure um backup completo para voltar uma migração com fornecedores cadastrados.';
                    END IF;
                END $$;
                """);

            migrationBuilder.DropTable(
                name: "purchases");

            migrationBuilder.DropTable(
                name: "suppliers");
        }
    }
}
