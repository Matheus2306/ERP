using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Erp.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class CashSessions : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "cash_sessions",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    OpenedById = table.Column<Guid>(type: "uuid", nullable: false),
                    OpeningAmount = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false),
                    OpeningReason = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: false),
                    OpenedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    ClosedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_cash_sessions", x => x.Id);
                    table.CheckConstraint("ck_cash_sessions_open_amount", "\"OpeningAmount\" >= 0");
                    table.ForeignKey(
                        name: "FK_cash_sessions_erp_users_OpenedById",
                        column: x => x.OpenedById,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "cash_movements",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    CashSessionId = table.Column<Guid>(type: "uuid", nullable: false),
                    Kind = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(18,2)", precision: 18, scale: 2, nullable: false),
                    Reason = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: false),
                    ActorId = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    SaleId = table.Column<Guid>(type: "uuid", nullable: true),
                    PostClose = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_cash_movements", x => x.Id);
                    table.CheckConstraint("ck_cash_movements_origin", "(\"Kind\" IN ('supply', 'withdrawal')\n AND \"Amount\" > 0 AND \"SaleId\" IS NULL AND NOT \"PostClose\")\nOR (\"Kind\" = 'receipt' AND \"Amount\" >= 0 AND \"SaleId\" IS NOT NULL AND NOT \"PostClose\")\nOR (\"Kind\" = 'reversal' AND \"Amount\" >= 0 AND \"SaleId\" IS NOT NULL)");
                    table.ForeignKey(
                        name: "FK_cash_movements_cash_sessions_CashSessionId",
                        column: x => x.CashSessionId,
                        principalTable: "cash_sessions",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_cash_movements_erp_users_ActorId",
                        column: x => x.ActorId,
                        principalTable: "erp_users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_cash_movements_ActorId",
                table: "cash_movements",
                column: "ActorId");

            migrationBuilder.CreateIndex(
                name: "IX_cash_movements_CashSessionId",
                table: "cash_movements",
                column: "CashSessionId");

            migrationBuilder.CreateIndex(
                name: "IX_cash_movements_SaleId_Kind",
                table: "cash_movements",
                columns: new[] { "SaleId", "Kind" },
                unique: true,
                filter: "\"SaleId\" IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "ux_cash_sessions_open_operator",
                table: "cash_sessions",
                column: "OpenedById",
                unique: true,
                filter: "\"ClosedAt\" IS NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "cash_movements");

            migrationBuilder.DropTable(
                name: "cash_sessions");
        }
    }
}
