from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied
from apps.automation_engine.views import AutomationAPI
from apps.automation_engine.models import WorkflowRun
from apps.form_builder.bindings import fail
from apps.form_builder.services import owner_fields
from apps.access_management.services import engine_context
from .runtime import advance


def payload(run, user):
    node=next(n for n in run.version.schema['nodes'] if n['id']==run.node_id)
    assigned=run.assignee.casefold() in (str(user.pk).casefold(),user.email.casefold())
    can_resume=run.status=='waiting' and (assigned or (node['kind']=='delay' and run.due_at and run.due_at<=timezone.now()))
    return {'id':str(run.pk),'workflow':run.version.schema['name'],'version':run.version.version,'recordId':str(run.record_id),'status':run.status,'node':node['name'],'kind':node['kind'],'assignee':run.assignee,'dueAt':run.due_at,'canResume':bool(can_resume),'trace':run.state.get('trace',[]),'updatedAt':run.updated_at.isoformat()}


class LiveRunsAPI(AutomationAPI):
    def get(self,request,run_id=None):
        context,_=self.scope(request,'workflow','view')
        qs=WorkflowRun.objects.filter(is_del=False,**{'version__definition__'+k:v for k,v in owner_fields(context).items()}).select_related('version').order_by('-created_at')
        if run_id: return Response(payload(get_object_or_404(qs,pk=run_id),request.user))
        return Response([payload(r,request.user) for r in qs[:200]])

    @transaction.atomic
    def post(self,request,run_id=None):
        if run_id is None: fail('Workflow run ID required.')
        context,_=self.scope(request,'workflow','view',True)
        run=get_object_or_404(WorkflowRun.objects.select_for_update().select_related('version'),pk=run_id,is_del=False,**{'version__definition__'+k:v for k,v in owner_fields(context).items()})
        info=payload(run,request.user)
        if not info['canResume']: raise PermissionDenied('Only the assigned user may complete this pending task (or an elapsed delay).')
        outcome=request.data.get('outcome') if isinstance(request.data,dict) else None
        allowed={'approval':['approved','rejected'],'task':['completed'],'input':['completed'],'delay':['next']}
        if outcome not in allowed.get(info['kind'],[]): fail('Invalid workflow outcome.')
        engine_context(request,'data_model_designer','view_records')
        if info['kind']=='input': fail('Live input form submission is not supported yet.')
        advance(run,context,request.user,outcome,request=request)
        return Response(payload(run,request.user))
