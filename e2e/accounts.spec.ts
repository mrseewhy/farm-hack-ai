import { expect, test, type Page } from "@playwright/test";
import { enterCode, invite, join, setUpSecondStep, signUpAdmin, uniqueAdminEmail, uniqueEmail } from "./helpers";

const modal = (p: Page) => p.getByRole("dialog");
const row = (p: Page, email: string) => p.locator("main li").filter({hasText:email});

async function login(p: Page, email:string,password:string) {
  await p.goto("/login");
  await p.getByLabel("Email address").fill(email);
  await p.getByLabel("Password",{exact:true}).fill(password);
  await p.getByRole("button",{name:"Sign in",exact:true}).click();
}

async function toggleBan(p:Page,email:string,ban:boolean) {
  await row(p,email).getByRole("button",{name:ban?"Ban":"Unban",exact:true}).click();
  await modal(p).getByRole("button",{name:ban?"Ban account":"Lift ban"}).click();
  await expect(row(p,email)).toContainText(ban?"Banned":"Active");
}

async function remove(p:Page,email:string) {
  await row(p,email).getByRole("button",{name:"Delete"}).click();
  await modal(p).getByLabel("Type the account email").fill(email);
  await modal(p).getByRole("button",{name:"Delete account"}).click();
  await expect(row(p,email)).toHaveCount(0);
}

test("staff management is admin-only, and bans stop both active and new sessions",async({page,browser})=>{
  const owner=uniqueAdminEmail(), managerEmail=uniqueEmail("manager"), farmerEmail=uniqueEmail("grower");
  await signUpAdmin(page,{email:owner,name:"Team lead"});
  await page.getByRole("link",{name:"Admins",exact:true}).click();
  await expect(row(page,owner).getByRole("button")).toHaveCount(0);
  const password="Manager-own-password", farmerPassword="Farmer-own-password";
  const manager=await browser.newPage();
  await join(manager,await invite(page,"Farm manager",managerEmail,"manager"),password);
  await setUpSecondStep(manager,managerEmail,password);
  await manager.goto("/admin/admins");
  await expect(manager).toHaveURL("/admin/dashboard");
  await manager.getByRole("link",{name:"Farmers",exact:true}).click();
  await expect(manager.locator("main")).not.toContainText(owner);
  const farmer=await browser.newPage();
  await join(farmer,await invite(manager,"Farm member",farmerEmail),farmerPassword);
  await expect(farmer).toHaveURL("/chat");
  await page.reload();
  await manager.reload();
  await row(manager,farmerEmail).getByRole("button",{name:"Edit"}).click();
  const d=modal(manager);
  await d.getByLabel("Full name").fill("Field member");
  const hiddenRole=d.locator('input[name="role"]');
  await hiddenRole.evaluate(el=>(el as HTMLInputElement).value="admin");
  await d.getByRole("button",{name:"Save changes"}).click();
  await expect(d.getByRole("alert")).toContainText("permission");
  await hiddenRole.evaluate(el=>(el as HTMLInputElement).value="farmer");
  await d.getByRole("button",{name:"Save changes"}).click();
  await expect(row(manager,farmerEmail)).toContainText("Field member");
  await toggleBan(manager,farmerEmail,true);
  await farmer.goto("/profile");
  await expect(farmer).toHaveURL("/login");
  await login(farmer,farmerEmail,farmerPassword);
  await expect(farmer.locator("main [role=alert]").first()).toBeVisible();
  await toggleBan(manager,farmerEmail,false);
  // The two browser contexts share the local sign-in rate limit.
  await farmer.waitForTimeout(10500);
  await login(farmer,farmerEmail,farmerPassword);
  await expect(farmer).toHaveURL("/chat");
  await page.goto("/admin/farmers?q="+encodeURIComponent(farmerEmail));
  await row(page,farmerEmail).getByRole("link",{name:"View activity"}).click();
  await expect(page.getByText("Signed in").first()).toBeVisible();
  await remove(manager,farmerEmail);
  await farmer.goto("/profile");
  await expect(farmer).toHaveURL("/login");
  await manager.goto("/admin/activity");
  await expect(manager.getByText("Deleted a farmer account")).toBeVisible();
  await expect(manager.getByText("Platform activity")).toHaveCount(0);
  await page.goto("/admin/admins");
  await toggleBan(page,managerEmail,true);
  await manager.goto("/admin/dashboard");
  await expect(manager).toHaveURL("/login");
  await toggleBan(page,managerEmail,false);
  await row(page,managerEmail).getByRole("button",{name:"Edit"}).click();
  await modal(page).getByLabel("Role").selectOption("admin");
  await modal(page).getByRole("button",{name:"Save changes"}).click();
  await expect(row(page,managerEmail)).toContainText("admin");
  await login(manager,managerEmail,password);
  await enterCode(manager,managerEmail);
  await expect(manager).toHaveURL("/admin/dashboard");
  await expect(manager.getByRole("link",{name:"Admins",exact:true})).toBeVisible();
  await remove(page,managerEmail);
  await manager.goto("/admin/admins");
  await expect(manager).toHaveURL("/login");
  await manager.close();
  await farmer.close();
});
