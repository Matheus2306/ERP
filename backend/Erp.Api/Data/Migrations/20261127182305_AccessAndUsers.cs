using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace Erp.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AccessAndUsers : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "erp_profiles",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    NormalizedName = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    Role = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_erp_profiles", x => x.Id);
                    table.CheckConstraint("ck_erp_profiles_role", "\"Role\" IN ('admin', 'gerente', 'caixa', 'estoque', 'financeiro')");
                });

            migrationBuilder.CreateTable(
                name: "erp_users",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    StoreId = table.Column<int>(type: "integer", nullable: false),
                    Name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    Email = table.Column<string>(type: "character varying(254)", maxLength: 254, nullable: false),
                    NormalizedEmail = table.Column<string>(type: "character varying(254)", maxLength: 254, nullable: false),
                    ProfileId = table.Column<Guid>(type: "uuid", nullable: false),
                    PasswordHash = table.Column<string>(type: "character varying(512)", maxLength: 512, nullable: false),
                    Active = table.Column<bool>(type: "boolean", nullable: false),
                    IsBootstrap = table.Column<bool>(type: "boolean", nullable: false),
                    SessionVersion = table.Column<Guid>(type: "uuid", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_erp_users", x => x.Id);
                    table.CheckConstraint("ck_erp_users_bootstrap", "NOT \"IsBootstrap\" OR (\"Active\" AND \"ProfileId\" = '8a26a384-aa78-49e8-8881-003ca0000001')");
                    table.ForeignKey(
                        name: "FK_erp_users_erp_profiles_ProfileId",
                        column: x => x.ProfileId,
                        principalTable: "erp_profiles",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_erp_users_stores_StoreId",
                        column: x => x.StoreId,
                        principalTable: "stores",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.InsertData(
                table: "erp_profiles",
                columns: new[] { "Id", "Name", "NormalizedName", "Role" },
                values: new object[,]
                {
                    { new Guid("8a26a384-aa78-49e8-8881-003ca0000001"), "Administrador", "ADMINISTRADOR", "admin" },
                    { new Guid("8a26a384-aa78-49e8-8881-003ca0000002"), "Gerente", "GERENTE", "gerente" },
                    { new Guid("8a26a384-aa78-49e8-8881-003ca0000003"), "Caixa", "CAIXA", "caixa" },
                    { new Guid("8a26a384-aa78-49e8-8881-003ca0000004"), "Estoque", "ESTOQUE", "estoque" },
                    { new Guid("8a26a384-aa78-49e8-8881-003ca0000005"), "Financeiro", "FINANCEIRO", "financeiro" }
                });

            migrationBuilder.CreateIndex(
                name: "IX_erp_profiles_NormalizedName",
                table: "erp_profiles",
                column: "NormalizedName",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_erp_users_IsBootstrap",
                table: "erp_users",
                column: "IsBootstrap",
                unique: true,
                filter: "\"IsBootstrap\"");

            migrationBuilder.CreateIndex(
                name: "IX_erp_users_NormalizedEmail",
                table: "erp_users",
                column: "NormalizedEmail",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_erp_users_ProfileId",
                table: "erp_users",
                column: "ProfileId");

            migrationBuilder.CreateIndex(
                name: "IX_erp_users_StoreId",
                table: "erp_users",
                column: "StoreId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "erp_users");

            migrationBuilder.DropTable(
                name: "erp_profiles");
        }
    }
}
