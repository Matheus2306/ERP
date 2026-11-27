using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Erp.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class StockOpening : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "stock_movements",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    ProductId = table.Column<Guid>(type: "uuid", nullable: false),
                    Kind = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                    Quantity = table.Column<int>(type: "integer", nullable: false),
                    BalanceAfter = table.Column<int>(type: "integer", nullable: false),
                    OriginId = table.Column<Guid>(type: "uuid", nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Reason = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("pk_stock_movements", x => x.Id);
                    table.CheckConstraint("ck_stock_movements_balance", " \"BalanceAfter\" >= 0 ");
                    table.CheckConstraint("ck_stock_movements_quantity", "(\"Kind\" = 'opening' AND \"Quantity\" > 0 AND \"Quantity\" = \"BalanceAfter\")\nOR (\"Kind\" = 'sale' AND \"Quantity\" < 0)\nOR (\"Kind\" = 'reversal' AND \"Quantity\" > 0)");
                    table.ForeignKey(
                        name: "FK_stock_movements_erp_users_ActorId",
                        column: x => x.ActorId,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_stock_movements_products_ProductId",
                        column: x => x.ProductId,
                        principalTable: "products",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_stock_movements_ActorId",
                table: "stock_movements",
                column: "ActorId");

            migrationBuilder.CreateIndex(
                name: "IX_stock_movements_ProductId_Kind_OriginId",
                table: "stock_movements",
                columns: new[] { "ProductId", "Kind", "OriginId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "ux_stock_movements_opening",
                table: "stock_movements",
                column: "ProductId",
                unique: true,
                filter: " \"Kind\" = 'opening' ");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM stock_movements) THEN
                        RAISE EXCEPTION 'Restaure um backup completo para voltar uma migração com movimentos de estoque.';
                    END IF;
                END $$;
                """);

            migrationBuilder.DropTable(
                name: "stock_movements");
        }
    }
}
