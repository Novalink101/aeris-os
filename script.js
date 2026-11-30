function togglePassword(id, button){
  const field=document.getElementById(id);
  if(!field)return;
  field.type=field.type==="password"?"text":"password";
  button.textContent=field.type==="password"?"Show":"Hide";
}
function showNotice(message){
  const box=document.querySelector(".notice");
  if(box){box.textContent=message;box.classList.add("show");}
}
document.addEventListener("DOMContentLoaded",()=>{
  const form=document.querySelector("form[data-demo]");
  if(!form)return;
  form.addEventListener("submit",event=>{
    event.preventDefault();
    if(!form.reportValidity())return;
    const password=document.getElementById("password");
    const confirm=document.getElementById("confirmPassword");
    if(password&&confirm&&password.value!==confirm.value){
      showNotice("Your passwords do not match. Please check them and try again.");
      return;
    }
    showNotice(form.dataset.message||"This is a frontend demo. Backend services are not connected yet.");
  });
  document.querySelectorAll("[data-demo-link]").forEach(link=>{
    link.addEventListener("click",event=>{
      event.preventDefault();
      showNotice("This link is a design placeholder. Connect it when the backend is ready.");
    });
  });
});
